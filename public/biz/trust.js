// Galaxy Business: trust, identity and community. Backend: src/routes/biztrust.js (/api/biz/...). Styles: /biz/trust.css (loaded here).
//
// Small pieces other pages drop in
//   skillBadges(el, { xuid })          verified skill badges + level + reply time + fair chips for one member (empty when there is nothing to show)
//   levelChip(level)                   "Rising" / "Established" / "Top Rated" pill (level = { id, name } or the id). null when none.
//   responseChip(response)             "Usually replies in 1 hour" (response = { label } from GET /api/biz/trust/:xuid). null when none.
//   fairChip(fair)                     "Fair" pill while a hiring fair runs. null when none.
//   applyTheme(el, theme)              puts a member's / company's banner, accent, font and density on a profile element (theme from the API)
//   pinnedLink(theme)                  the pinned intro link as a safe <a> (https only), or null
//   printLink({ kind, id, label })     "Save as PDF" link to the printable invoice / receipt (kind: invoice | receipt-invoice | receipt-sale | receipt-gig)
// Mounts (each gets ctx = { me, biz, toast, arg, go } and, for company ones, ctx.company)
//   mountLevelMeter(el, ctx)           own profile: level, progress to the next one, badges, reply time
//   mountThemeEditor(el, ctx)          banner, accent, font, density, pinned link. Company when ctx.company is set, else the member. ctx.ent.profileThemes unlocks everything
//   mountCompanyStory(el, ctx)         company timeline (automatic milestones + the Founder's own)
//   mountBrandKit(el, ctx)             logo, colours, fonts, tagline, about text
//   mountMentors(el, ctx)              page: find a mentor, my chats, become a mentor
//   mountCofounders(el, ctx)           page: co-founder cards, filters, "Say hi", my card
//   mountFair(el, ctx)                 page: hiring fairs (ctx.arg = a fair id); staff can schedule one
//   mountTrendingSkills(el, ctx)       top 20 skills this week with arrows and sparklines
import { h, getJson, postJson, openDialog } from "/js/dialog.js";
import { money } from "/js/money.js";
import { pickImage } from "/biz/images.js";

if (!document.querySelector("link[data-tr-css]")) document.head.append(h("link", { rel: "stylesheet", href: "/biz/trust.css", "data-tr-css": "1" }));

// ---------- helpers ----------
const ICONS = {
  medal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="5.5"/><path d="M8.6 13.6 7 21l5-2.6 5 2.6-1.6-7.4"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M19 12l-7 7-7-7"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};
const icon = (name, cls = "") => { const s = h("span", { class: `bt-ic ${cls}`.trim(), "aria-hidden": "true" }); s.innerHTML = ICONS[name]; return s; };
const msg = (e) => (e && e.message) || "That didn't work. Please try again.";
const when = (iso, opts = { day: "numeric", month: "short", year: "numeric" }) => (iso ? new Date(iso).toLocaleDateString(undefined, opts) : "");
const whenTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
const localInput = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const cap = (s) => String(s || "").replace(/\b\w/g, (c) => c.toUpperCase());
const skeleton = () => h("div", { class: "bt", "aria-busy": "true", "aria-label": "Loading" }, h("div", { class: "bt-skel" }), h("div", { class: "bt-skel short" }));
const errorBox = (e, retry) => h("div", { class: "bt-card" }, h("p", { class: "bt-err", role: "alert", text: msg(e) }), retry ? h("button", { type: "button", class: "btn btn-secondary bt-btn", text: "Try again", onclick: retry }) : null);
const empty = (text) => h("p", { class: "bt-empty", text });
const area = (max, value = "", rows = 3, ph = "") => { const t = h("textarea", { class: "input", maxlength: String(max), rows: String(rows), placeholder: ph }); t.value = value; return t; };
const input = (max, value = "", ph = "", type = "text") => { const i = h("input", { class: "input", type, maxlength: String(max), placeholder: ph }); i.value = value; return i; };
const lab = (text, control, hint) => h("label", { class: "bt-field" }, h("span", { text }), control, hint ? h("small", { text: hint }) : null);
const btn = (text, onclick, kind = "secondary", extra = {}) => h("button", { type: "button", class: `btn btn-${kind} bt-btn`, text, onclick, ...extra });
// runs an action with the button disabled; shows the error under the form instead of throwing
async function act(button, fn, { toast, errBox } = {}) {
  if (button) button.disabled = true;
  if (errBox) errBox.textContent = "";
  try { return await fn(); }
  catch (e) { if (errBox) errBox.textContent = msg(e); else toast?.(msg(e)); return null; }
  finally { if (button) button.disabled = false; }
}
// a page with tabs. tabs: [[id, label, render(box)]]
function tabs(el, list, start) {
  const bar = h("div", { class: "bt-tabs", role: "tablist" }), box = h("div", { class: "bt-panel" });
  let cleanup = null;
  const show = async (id) => {
    for (const b of bar.children) b.setAttribute("aria-selected", String(b.dataset.id === id));
    box.replaceChildren(skeleton());
    try { await list.find((t) => t[0] === id)[2](box); } catch (e) { box.replaceChildren(errorBox(e, () => show(id))); }
  };
  for (const [id, label] of list) bar.append(h("button", { type: "button", role: "tab", class: "bt-tab", "data-id": id, text: label, "aria-selected": "false", onclick: () => show(id) }));
  el.replaceChildren(h("div", { class: "bt" }, bar, box));
  show(start || list[0][0]);
  return () => cleanup?.();
}

// ---------- chips ----------
const LEVEL_TEXT = { rising: "Rising", established: "Established", top: "Top Rated" };
export function levelChip(level) {
  const id = typeof level === "string" ? level : level?.id;
  if (!LEVEL_TEXT[id]) return null;
  return h("span", { class: `bt-chip bt-lv bt-lv-${id}`, title: "Talent level, based on completed gigs, ratings, on-time delivery and disputes" }, icon("medal"), h("span", { text: LEVEL_TEXT[id] }));
}
export function responseChip(response) {
  if (!response?.label) return null;
  return h("span", { class: "bt-chip bt-resp", title: "Based on how fast they answered recent messages" }, icon("clock"), h("span", { text: response.label }));
}
export function fairChip(fair) {
  if (!fair) return null;
  return h("span", { class: "bt-chip bt-fairchip", title: fair.title || "Hiring fair" }, icon("spark"), h("span", { text: "Fair" }));
}
const medal = (b) => h("li", { class: `bt-badge bt-t-${b.tier}`, title: `${b.tierName}: ${b.reviews} review${b.reviews === 1 ? "" : "s"}` },
  h("span", { class: "bt-badge-medal" }, icon("medal")),
  h("span", { class: "bt-badge-text" }, h("span", { class: "bt-badge-tier", text: `${b.tierName} badge` }), h("b", { text: `${b.category} Pro` }), h("small", { text: `${b.gigs} gig${b.gigs === 1 ? "" : "s"} · ${b.avg.toFixed(1)} stars` })));

export async function skillBadges(el, { xuid } = {}) {
  el.replaceChildren();
  if (!xuid) return;
  try {
    const t = await getJson(`/api/biz/trust/${encodeURIComponent(xuid)}`);
    const chips = [levelChip(t.level), responseChip(t.response), fairChip(t.fair)].filter(Boolean);
    const out = [];
    if (chips.length) out.push(h("div", { class: "bt-chips" }, chips));
    if (t.badges.length) out.push(h("ul", { class: "bt-badges", "aria-label": "Verified skills" }, t.badges.map(medal)));
    if (out.length) el.replaceChildren(h("div", { class: "bt bt-flat" }, out));
  } catch { /* trust is a bonus: the profile works without it */ }
}

// ---------- 2: level meter on your own profile ----------
export async function mountLevelMeter(el, ctx = {}) {
  el.replaceChildren(skeleton());
  const load = async () => {
    try {
      const t = await getJson("/api/biz/trust/me");
      const p = t.progress, s = t.stats;
      const ring = (pct) => { const d = h("div", { class: "bt-ring", role: "img", "aria-label": `${pct} percent of the way to the next level` }); d.style.setProperty("--p", String(pct)); d.append(h("b", { text: p?.next ? `${pct}%` : "Max" })); return d; };
      const head = h("div", { class: "bt-levelhead" },
        ring(p?.pct ?? 0),
        h("div", {},
          h("p", { class: "bt-kicker", text: "Your talent level" }),
          h("h3", { class: "bt-bigname", text: t.level ? t.level.name : "Not yet leveled" }),
          h("p", { class: "bt-muted", text: p?.next ? `Next: ${p.next.name}` : t.level ? "You're at the top. Thank you." : "Finish your first gigs to start." }),
          h("div", { class: "bt-chips" }, [responseChip(t.response), fairChip(t.fair)].filter(Boolean))));
      const checks = (p?.checks || []).map((c) => h("li", { class: c.ok ? "ok" : "" },
        h("div", { class: "bt-check-top" }, h("span", { text: c.label }), h("span", { class: "bt-num", text: c.atMost ? `${c.have}% (max ${c.need}%)` : `${Number.isInteger(c.have) ? c.have : Number(c.have).toFixed(2)} / ${c.need}` })),
        h("div", { class: "bt-meter" }, h("i", { style: `width:${Math.round(c.pct * 100)}%` }))));
      const stats = h("p", { class: "bt-muted", text: `${s.gigs} completed gig${s.gigs === 1 ? "" : "s"}${s.avg !== null ? ` · ${s.avg.toFixed(2)} stars from ${s.reviews} review${s.reviews === 1 ? "" : "s"}` : ""}${s.ontime !== null ? ` · ${s.ontime}% on time` : ""}` });
      el.replaceChildren(h("div", { class: "bt" }, h("div", { class: "bt-card" }, head, checks.length ? h("ul", { class: "bt-checks" }, checks) : null, stats),
        t.badges.length ? h("div", { class: "bt-card" }, h("h3", { text: "Verified skills" }), h("ul", { class: "bt-badges" }, t.badges.map(medal))) : null));
    } catch (e) { el.replaceChildren(errorBox(e, load)); }
  };
  load();
}

// ---------- 4: profile themes ----------
const GRADIENT_CSS = {
  aurora: "linear-gradient(120deg, #6d5dfc, #e5457a 60%, #f59e0b)", dusk: "linear-gradient(120deg, #1e1b4b, #7c3aed 60%, #f472b6)", mint: "linear-gradient(120deg, #0f766e, #34d399 70%, #bef264)",
  ember: "linear-gradient(120deg, #7f1d1d, #ea580c 60%, #fbbf24)", ocean: "linear-gradient(120deg, #0c4a6e, #0ea5e9 60%, #67e8f9)", mono: "linear-gradient(120deg, #0d0c22, #3d3d4e 60%, #8c8ba0)",
  sunrise: "linear-gradient(120deg, #f97316, #f43f5e 55%, #8b5cf6)", orchid: "linear-gradient(120deg, #86198f, #db2777 60%, #fb7185)", forest: "linear-gradient(120deg, #14532d, #16a34a 60%, #a3e635)", slate: "linear-gradient(120deg, #334155, #64748b 60%, #cbd5e1)",
};
const FONT_CSS = {
  modern: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  editorial: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  technical: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};
const FONT_NAMES = { modern: ["Modern", "Clean and friendly"], editorial: ["Editorial", "Warm and classic"], technical: ["Technical", "Precise and compact"] };
const httpsOnly = (u) => { try { const x = new URL(String(u)); return x.protocol === "https:" && !x.username && !x.password ? x.href : ""; } catch { return ""; } };
const HEX = /^#[0-9a-f]{6}$/i;
export function pinnedLink(theme) {
  const url = httpsOnly(theme?.pinned?.url);
  if (!url) return null;
  return h("a", { class: "bt-pinned", href: url, target: "_blank", rel: "noopener noreferrer nofollow ugc", title: url }, icon("link"), h("span", { text: theme.pinned.label || new URL(url).hostname }));
}
// Puts the look on a profile element: a banner at the top, the accent colour, the font and the density. Safe to call again.
export function applyTheme(el, theme, { banner = true } = {}) {
  if (!el || !theme) return;
  el.classList.add("bt-themed");
  el.classList.toggle("bt-compact", theme.density === "compact");
  el.style.setProperty("--tr-font", FONT_CSS[theme.font] || FONT_CSS.modern);
  if (HEX.test(theme.accent || "")) {
    el.style.setProperty("--accent", theme.accent); el.style.setProperty("--accent-hover", theme.accent); el.style.setProperty("--accent-text", theme.accent);
    el.style.setProperty("--accent-tint", `color-mix(in srgb, ${theme.accent} 14%, transparent)`);
  } else for (const v of ["--accent", "--accent-hover", "--accent-text", "--accent-tint"]) el.style.removeProperty(v);
  el.querySelector(":scope > .bt-banner")?.remove();
  if (!banner) return;
  const b = h("div", { class: "bt-banner", role: "img", "aria-label": "Profile banner" });
  if (theme.bannerKind === "image" && theme.bannerImage?.url && /^\/api\/biz\/images\/\d+$/.test(theme.bannerImage.url)) {
    b.append(h("img", { src: theme.bannerImage.url, alt: "", loading: "lazy", decoding: "async" }));
  } else b.style.background = GRADIENT_CSS[theme.gradient] || GRADIENT_CSS.aurora;
  const pin = pinnedLink(theme);
  if (pin) b.append(pin);
  el.prepend(b);
}

export async function mountThemeEditor(el, ctx = {}) {
  const company = ctx.company || null;
  const kind = company ? "company" : "member", key = company ? String(company.id) : "me";
  const path = `/api/biz/themes/${kind}/${encodeURIComponent(key)}`;
  const entitled = Boolean(ctx.ent && ctx.ent.profileThemes);   // no flag = the basics only
  el.replaceChildren(skeleton());
  let data;
  try { data = await getJson(path); } catch (e) { el.replaceChildren(errorBox(e, () => mountThemeEditor(el, ctx))); return; }
  const full = entitled && data.theme.full !== false;
  const t = { ...data.theme }, basicG = new Set(data.basicGradients), basicA = data.basicAccents;
  const preview = h("div", { class: "bt-preview" }, h("div", { class: "bt-prev-body" },
    h("div", { class: "bt-prev-avatar" }), h("div", {}, h("b", { class: "bt-prev-name", text: company ? company.name : "Your name" }), h("p", { class: "bt-muted", text: "A sample of your profile" })),
    h("button", { type: "button", class: "btn btn-primary bt-btn", tabindex: "-1", text: "Hire" })));
  const draw = () => applyTheme(preview, t);
  const err = h("p", { class: "bt-err", role: "alert" });
  const locked = (text) => h("span", { class: "bt-lock" }, icon("lock"), h("span", { text }));
  const sw = h("div", { class: "bt-swatches", role: "radiogroup", "aria-label": "Banner style" });
  const drawSw = () => sw.replaceChildren(...data.gradients.map((g) => {
    const can = full || basicG.has(g);
    const b = h("button", { type: "button", role: "radio", class: "bt-sw", "aria-checked": String(t.bannerKind === "gradient" && t.gradient === g), "aria-label": cap(g), disabled: !can, title: can ? cap(g) : "Part of a BIZ plan",
      onclick: () => { t.bannerKind = "gradient"; t.gradient = g; t.bannerImage = null; drawSw(); draw(); } });
    b.style.background = GRADIENT_CSS[g];
    if (!can) b.append(icon("lock"));
    return b;
  }));
  const upload = btn(t.bannerImage ? "Change picture" : "Upload a banner", async (e) => {
    await act(e.currentTarget, async () => { const img = await pickImage({ maxEdge: 1600 }); if (img) { t.bannerKind = "image"; t.bannerImage = { id: img.id, url: img.url }; drawSw(); draw(); upload.textContent = "Change picture"; } }, { errBox: err });
  }, "secondary", { disabled: !full });
  const accents = h("div", { class: "bt-swatches", role: "radiogroup", "aria-label": "Accent colour" });
  const custom = h("input", { type: "color", class: "bt-color", "aria-label": "Custom accent colour", disabled: !full, hidden: !full, value: HEX.test(t.accent) ? t.accent : "#e5457a" });
  const drawAc = () => accents.replaceChildren(h("button", { type: "button", role: "radio", class: "bt-sw bt-sw-auto", "aria-checked": String(!t.accent), "aria-label": "Default colour", title: "Default", onclick: () => { t.accent = ""; drawAc(); draw(); } }, h("span", { text: "Auto" })),
    ...basicA.map((c) => { const b = h("button", { type: "button", role: "radio", class: "bt-sw bt-dot", "aria-checked": String(t.accent === c), "aria-label": c, onclick: () => { t.accent = c; drawAc(); draw(); } }); b.style.background = c; return b; }));
  custom.addEventListener("input", () => { t.accent = custom.value; drawAc(); draw(); });
  const fonts = h("div", { class: "bt-cards", role: "radiogroup", "aria-label": "Font pairing" });
  const drawFonts = () => fonts.replaceChildren(...Object.entries(FONT_NAMES).map(([id, [name, sub]]) => {
    const can = full || id === "modern";
    const b = h("button", { type: "button", role: "radio", class: "bt-fontcard", "aria-checked": String(t.font === id), disabled: !can, onclick: () => { t.font = id; drawFonts(); draw(); } },
      h("b", { text: name, style: `font-family:${FONT_CSS[id]}` }), h("small", { text: can ? sub : "Part of a BIZ plan" }));
    return b;
  }));
  const dens = h("div", { class: "bt-seg", role: "radiogroup", "aria-label": "Layout density" });
  const drawDens = () => dens.replaceChildren(...[["comfortable", "Comfortable"], ["compact", "Compact"]].map(([id, label]) => h("button", { type: "button", role: "radio", "aria-checked": String(t.density === id), disabled: !full && id !== "comfortable", text: label, onclick: () => { t.density = id; drawDens(); draw(); } })));
  const pinUrl = input(200, t.pinned?.url || "", "https://", "url"), pinLabel = input(40, t.pinned?.label || "", "Label, e.g. My portfolio");
  pinUrl.disabled = pinLabel.disabled = !full;
  const sync = () => { const u = httpsOnly(pinUrl.value.trim()); t.pinned = pinUrl.value.trim() && u ? { url: u, label: pinLabel.value.trim() } : null; draw(); };
  pinUrl.addEventListener("input", sync); pinLabel.addEventListener("input", sync);
  drawSw(); drawAc(); drawFonts(); drawDens(); draw();
  const save = btn("Save look", async (e) => {
    await act(e.currentTarget, async () => {
      if (pinUrl.value.trim() && !httpsOnly(pinUrl.value.trim())) throw new Error("The pinned link must start with https://");
      const r = await postJson(path, { gradient: t.gradient, bannerImageId: t.bannerKind === "image" ? t.bannerImage?.id : null, accent: t.accent, font: t.font, density: t.density, pinnedUrl: pinUrl.value.trim(), pinnedLabel: pinLabel.value.trim() });
      ctx.toast?.(r.message || "Saved."); ctx.reload?.();
    }, { errBox: err });
  }, "primary");
  const reset = btn("Reset", async (e) => { await act(e.currentTarget, async () => { await postJson(path, { reset: true }); ctx.toast?.("Back to the default look."); mountThemeEditor(el, ctx); }, { errBox: err }); }, "ghost");
  el.replaceChildren(h("div", { class: "bt" }, h("div", { class: "bt-card" },
    h("h3", {}, "Profile look", " ", h("small", { text: company ? "Your company page" : "Your public profile" })),
    full ? null : h("div", { class: "bt-upsell" }, icon("lock"), h("span", { text: "Basic styles are free. A BIZ plan unlocks every banner, custom colours, fonts, a banner picture and a pinned link." }), h("a", { href: "#/plans", text: "Compare plans" })),
    preview,
    h("div", { class: "bt-group" }, h("h4", { text: "Banner" }), sw, h("div", { class: "bt-row" }, upload, full ? null : locked("Pictures need a BIZ plan"))),
    h("div", { class: "bt-group" }, h("h4", { text: "Accent colour" }), h("div", { class: "bt-row" }, accents, custom)),
    h("div", { class: "bt-group" }, h("h4", { text: "Font pairing" }), fonts),
    h("div", { class: "bt-group" }, h("h4", { text: "Layout" }), dens),
    h("div", { class: "bt-group" }, h("h4", { text: "Pinned intro link" }), h("div", { class: "bt-two" }, lab("Address (https only)", pinUrl), lab("Label", pinLabel))),
    err, h("div", { class: "bt-row end" }, reset, save))));
}

// ---------- 5: company story ----------
export async function mountCompanyStory(el, ctx = {}) {
  const id = ctx.company?.id;
  if (!id) { el.replaceChildren(empty("Open a company to see its story.")); return; }
  el.replaceChildren(skeleton());
  const load = async () => {
    try {
      const d = await getJson(`/api/biz/story/${id}`);
      const items = d.items.map((i) => h("li", { class: `bt-tl-item${i.auto ? " auto" : ""}` },
        h("span", { class: "bt-tl-dot" }),
        h("div", { class: "bt-tl-card" },
          h("div", { class: "bt-tl-top" }, h("time", { datetime: i.at, text: when(i.at) }), i.auto ? h("span", { class: "bt-tag", text: "Milestone" }) : null),
          h("h4", { text: i.title }), i.body ? h("p", { text: i.body }) : null,
          i.image ? h("img", { class: "bt-tl-img", src: i.image.url, alt: "", loading: "lazy" }) : null,
          d.canEdit && !i.auto ? h("button", { type: "button", class: "bt-x", "aria-label": `Remove ${i.title}`, onclick: async (e) => {
            if (!confirm("Remove this entry from your story?")) return;
            await act(e.currentTarget, async () => { await postJson(`/api/biz/story/${id}/${encodeURIComponent(i.id)}/delete`, {}); await load(); }, { toast: ctx.toast });
          } }, icon("trash")) : null)));
      el.replaceChildren(h("div", { class: "bt" }, h("div", { class: "bt-card" },
        h("h3", {}, `${d.company.name}'s story`, d.canEdit ? btn("Add a milestone", () => addDialog(), "secondary", { class: "btn btn-secondary bt-btn bt-sm" }) : null),
        items.length ? h("ol", { class: "bt-timeline" }, items) : empty("The story starts here."))));
    } catch (e) { el.replaceChildren(errorBox(e, load)); }
  };
  const addDialog = () => {
    const title = input(60, "", "e.g. Opened our second shop"), body = area(300, "", 3, "Tell it in a sentence or two"), date = input(10, new Date().toISOString().slice(0, 10), "", "date");
    let image = null; const pic = h("span", { class: "bt-muted", text: "No picture" });
    const pick = btn("Add a picture", async (e) => { await act(e.currentTarget, async () => { const r = await pickImage({ maxEdge: 1200 }); if (r) { image = r; pic.textContent = "Picture added"; } }, { toast: ctx.toast }); }, "secondary");
    openDialog({ title: "Add a milestone", body: h("div", { class: "bt-form" }, lab("Title", title), lab("Date", date), lab("What happened (300 characters)", body), h("div", { class: "bt-row" }, pick, pic)),
      actions: [{ label: "Cancel" }, { label: "Add", kind: "primary", onClick: async () => { await postJson(`/api/biz/story/${id}`, { title: title.value, body: body.value, date: date.value, imageId: image?.id }); ctx.toast?.("Added to your story."); load(); } }] });
  };
  load();
}

// ---------- 6: brand kit ----------
export async function mountBrandKit(el, ctx = {}) {
  const id = ctx.company?.id;
  if (!id) { el.replaceChildren(empty("Open a company to see its brand kit.")); return; }
  el.replaceChildren(skeleton());
  let d;
  try { d = await getJson(`/api/biz/brandkit/${id}`); } catch (e) { el.replaceChildren(errorBox(e, () => mountBrandKit(el, ctx))); return; }
  const k = { ...d.kit, colors: [...d.kit.colors] };
  const err = h("p", { class: "bt-err", role: "alert" });
  const prev = h("div", { class: "bt-kitprev" });
  const colors = h("div", { class: "bt-colors" });
  const hf = h("select", { class: "input", "aria-label": "Heading font" }, d.fonts.map((f) => h("option", { value: f, text: cap(f) })));
  const bf = h("select", { class: "input", "aria-label": "Body font" }, d.fonts.map((f) => h("option", { value: f, text: cap(f) })));
  hf.value = k.headingFont; bf.value = k.bodyFont;
  const tag = input(80, k.tagline, "A short line about your company"), about = area(500, k.boilerplate, 4, "Two or three sentences that describe the company");
  const draw = () => {
    prev.replaceChildren(
      h("div", { class: "bt-kitbar", style: `background:linear-gradient(90deg, ${k.colors.join(", ")})` }),
      h("div", { class: "bt-kitbody" },
        k.logoUrl ? h("img", { class: "bt-kitlogo", src: k.logoUrl, alt: "" }) : h("span", { class: "bt-kitlogo ph", text: (ctx.company.name || "?").slice(0, 1).toUpperCase() }),
        h("div", {}, h("b", { class: "bt-kithead", style: `font-family:${FONT_CSS[hf.value]}`, text: ctx.company.name }), h("p", { style: `font-family:${FONT_CSS[bf.value]}`, class: "bt-muted", text: tag.value || "Your tagline appears here" }))),
      h("p", { class: "bt-kitabout", style: `font-family:${FONT_CSS[bf.value]}`, text: about.value || "Your about text appears at the bottom of invoices and receipts." }));
    colors.replaceChildren(...k.colors.map((c, i) => {
      const inp = h("input", { type: "color", class: "bt-color", value: c, "aria-label": `Brand colour ${i + 1}`, disabled: !d.canEdit });
      inp.addEventListener("input", () => { k.colors[i] = inp.value; prev.querySelector(".bt-kitbar").style.background = `linear-gradient(90deg, ${k.colors.join(", ")})`; });
      return h("span", { class: "bt-colorwrap" }, inp, d.canEdit && k.colors.length > 2 ? h("button", { type: "button", class: "bt-x sm", "aria-label": `Remove colour ${i + 1}`, onclick: () => { k.colors.splice(i, 1); draw(); } }, icon("trash")) : null);
    }), d.canEdit && k.colors.length < 4 ? btn("Add colour", () => { k.colors.push("#6d5dfc"); draw(); }, "ghost", { class: "btn btn-ghost bt-btn bt-sm" }) : null);
  };
  [hf, bf, tag, about].forEach((x) => x.addEventListener("input", draw));
  [hf, bf, tag, about].forEach((x) => { x.disabled = !d.canEdit; });
  draw();
  const logoBtn = btn(k.logoImage ? "Change invoice logo" : "Use a different logo on invoices", async (e) => { await act(e.currentTarget, async () => { const r = await pickImage({ maxEdge: 600 }); if (r) { k.logoImage = r.id; k.logoUrl = r.url; draw(); logoBtn.textContent = "Change invoice logo"; } }, { errBox: err }); }, "secondary", { disabled: !d.canEdit });
  const save = btn("Save brand kit", async (e) => {
    await act(e.currentTarget, async () => { const r = await postJson(`/api/biz/brandkit/${id}`, { logoImageId: k.logoImage, colors: k.colors, headingFont: hf.value, bodyFont: bf.value, tagline: tag.value, boilerplate: about.value }); ctx.toast?.(r.message || "Saved."); }, { errBox: err });
  }, "primary");
  el.replaceChildren(h("div", { class: "bt" }, h("div", { class: "bt-card" },
    h("h3", {}, "Brand kit", " ", h("small", { text: "Used on invoices, receipts and share cards" })), prev,
    d.canEdit ? h("div", { class: "bt-form" }, h("div", { class: "bt-row" }, logoBtn), lab("Brand colours (2 to 4)", colors), h("div", { class: "bt-two" }, lab("Heading font", hf), lab("Body font", bf)), lab("Tagline", tag), lab("About text", about), err, h("div", { class: "bt-row end" }, save)) : h("p", { class: "bt-muted", text: "Only the Founder and Co-Founders can change the brand kit." }))));
}

// ---------- 7: print links ----------
export function printLink({ kind = "invoice", id, label } = {}) {
  const href = { invoice: `/api/biz/print/invoice/${Number(id)}`, "receipt-invoice": `/api/biz/print/receipt/invoice/${Number(id)}`, "receipt-sale": `/api/biz/print/receipt/sale/${Number(id)}`, "receipt-gig": `/api/biz/print/receipt/gig/${Number(id)}` }[kind];
  if (!href || !Number(id)) return null;
  return h("a", { class: "btn btn-secondary bt-btn bt-sm", href, target: "_blank", rel: "noopener" }, icon("print"), h("span", { text: label || (kind === "invoice" ? "Print invoice" : "Print receipt") }));
}

// ---------- 8: mentors ----------
const stars = (n) => `${"★".repeat(Math.round(n))}${"☆".repeat(5 - Math.round(n))}`;
export function mountMentors(el, ctx = {}) {
  const go = (id) => tabs(el, [["find", "Find a mentor", findTab], ["chats", "My chats", chatsTab], ["me", "Become a mentor", meTab]], id);
  const state = { topic: "", q: "" };
  async function findTab(box) {
    const d = await getJson(`/api/biz/mentors?topic=${encodeURIComponent(state.topic)}&q=${encodeURIComponent(state.q)}`);
    const search = h("input", { class: "input", type: "search", placeholder: "Search mentors", value: state.q, maxlength: 40, "aria-label": "Search mentors" });
    search.addEventListener("change", () => { state.q = search.value; findTab(box).catch((e) => box.replaceChildren(errorBox(e))); });
    const chips = h("div", { class: "bt-filters" }, [["", "All topics"], ...d.topics.map((t) => [t, cap(t)])].map(([v, label]) => h("button", { type: "button", class: "bt-pill", "aria-pressed": String(state.topic === v), text: label, onclick: () => { state.topic = v; findTab(box).catch((e) => box.replaceChildren(errorBox(e))); } })));
    const cards = d.mentors.map((m) => h("article", { class: "bt-person" },
      h("div", { class: "bt-avatar", "aria-hidden": "true", text: m.name.slice(0, 1).toUpperCase() }),
      h("div", { class: "bt-person-main" }, h("h4", { text: m.name }),
        m.rating ? h("p", { class: "bt-stars", "aria-label": `${m.rating.avg} stars from ${m.rating.n} chats` }, h("span", { text: stars(m.rating.avg) }), h("small", { text: ` ${m.rating.avg.toFixed(1)} (${m.rating.n})` })) : h("p", { class: "bt-muted", text: "New mentor" }),
        m.blurb ? h("p", { text: m.blurb }) : null,
        h("div", { class: "bt-tags" }, m.topics.map((t) => h("span", { class: "bt-tag", text: cap(t) }))),
        m.availability ? h("p", { class: "bt-muted", text: `Usually free: ${m.availability}` }) : null),
      btn(m.full ? "Fully booked" : "Ask for a 20-minute chat", () => requestDialog(m), "primary", { disabled: m.full || !d.linked })));
    box.replaceChildren(h("div", { class: "bt-card" }, h("h3", {}, "Find a mentor", " ", h("small", { text: "Free 20-minute chats with experienced players" })), search, chips,
      d.linked ? null : h("p", { class: "bt-empty", text: "Link your Minecraft account to ask for a chat." }),
      cards.length ? h("div", { class: "bt-grid" }, cards) : empty("No mentors match yet. Try another topic.")));
  }
  const requestDialog = (m) => {
    const topic = h("select", { class: "input" }, m.topics.map((t) => h("option", { value: t, text: cap(t) }))), message = area(300, "", 4, `Hi ${m.name}, I'd love your help with...`);
    openDialog({ title: `Ask ${m.name} for a chat`, body: h("div", { class: "bt-form" }, h("p", { class: "bt-muted", text: "A chat is about 20 minutes. Free. Your mentor will propose times." }), lab("Topic", topic), lab("What would you like to talk about?", message)),
      actions: [{ label: "Cancel" }, { label: "Send request", kind: "primary", onClick: async () => { const r = await postJson("/api/biz/mentors/request", { mentor: m.xuid, topic: topic.value, message: message.value }); ctx.toast?.(r.message); go("chats"); return true; } }] });
  };
  async function chatsTab(box) {
    const d = await getJson("/api/biz/mentors/me");
    const status = { pending: "Waiting for an answer", offered: "Choose a time", scheduled: "Booked", done: "Finished", declined: "Declined", cancelled: "Cancelled" };
    const row = (r, asMentor) => {
      const other = asMentor ? r.apprentice : r.mentor, live = ["pending", "offered", "scheduled"].includes(r.status);
      const actions = [];
      const refresh = () => chatsTab(box).catch((e) => box.replaceChildren(errorBox(e)));
      const post = (path, body, ok) => async (e) => { await act(e.currentTarget, async () => { const x = await postJson(`/api/biz/mentors/requests/${r.id}/${path}`, body || {}); ctx.toast?.(x.message); refresh(); }, { toast: ctx.toast }); };
      if (asMentor && r.status === "pending") actions.push(btn("Accept and propose times", () => offerDialog(r, refresh), "primary"), btn("Decline", post("respond", { accept: false }), "ghost"));
      if (!asMentor && r.status === "offered") actions.push(h("span", { class: "bt-muted", text: "Pick a time that suits you:" }));
      if (!asMentor && r.status === "offered") for (const s of r.slots) actions.push(btn(whenTime(s), post("pick", { slot: s }), "secondary"));
      if (r.status === "scheduled" && new Date(r.chosenAt) <= new Date()) actions.push(btn("Mark as done", post("done"), "primary"));
      if (!asMentor && r.status === "done" && r.rating === null) actions.push(btn("Rate this chat", () => rateDialog(r, refresh), "primary"));
      if (live) actions.push(btn("Cancel", () => { if (confirm("Cancel this chat?")) post("cancel")({ currentTarget: null }); }, "ghost"));
      return h("li", { class: `bt-chat st-${r.status}` }, h("div", { class: "bt-chat-top" }, h("b", { text: other.name }), h("span", { class: "bt-tag", text: status[r.status] })),
        r.topic ? h("p", { class: "bt-muted", text: cap(r.topic) }) : null, r.message ? h("p", { text: r.message }) : null,
        r.status === "scheduled" ? h("p", { class: "bt-when" }, icon("clock"), h("span", { text: whenTime(r.chosenAt) })) : null,
        r.rating ? h("p", { class: "bt-stars" }, h("span", { text: stars(r.rating) })) : null, actions.length ? h("div", { class: "bt-row" }, actions) : null);
    };
    const mine = d.asApprentice.map((r) => row(r, false)), theirs = d.asMentor.map((r) => row(r, true));
    box.replaceChildren(h("div", { class: "bt-card" }, h("h3", { text: "Chats I asked for" }), mine.length ? h("ul", { class: "bt-chats" }, mine) : empty("You haven't asked anyone yet. Find a mentor to start.")),
      d.profile ? h("div", { class: "bt-card" }, h("h3", { text: "Requests to me" }), theirs.length ? h("ul", { class: "bt-chats" }, theirs) : empty("No requests yet.")) : null);
  }
  const offerDialog = (r, refresh) => {
    const base = Date.now() + 24 * 3600e3, boxes = [0, 1, 2].map((i) => h("input", { class: "input", type: "datetime-local", "aria-label": `Time ${i + 1}`, value: localInput(new Date(base + i * 24 * 3600e3 - (base % 900000))) }));
    openDialog({ title: `Propose times to ${r.apprentice.name}`, body: h("div", { class: "bt-form" }, h("p", { class: "bt-muted", text: "Offer up to 3 times, in your own time zone. Clear a box to skip it." }), ...boxes.map((b, i) => lab(`Time ${i + 1}`, b))),
      actions: [{ label: "Cancel" }, { label: "Accept", kind: "primary", onClick: async () => { const slots = boxes.map((b) => b.value).filter(Boolean).map((v) => new Date(v).toISOString()); const x = await postJson(`/api/biz/mentors/requests/${r.id}/respond`, { accept: true, slots }); ctx.toast?.(x.message); refresh(); } }] });
  };
  const rateDialog = (r, refresh) => {
    let n = 5; const row = h("div", { class: "bt-seg", role: "radiogroup", "aria-label": "Rating" }), text = area(200, "", 3, "Optional: what helped?");
    const draw = () => row.replaceChildren(...[1, 2, 3, 4, 5].map((i) => h("button", { type: "button", role: "radio", "aria-checked": String(n === i), text: `${i} ★`, onclick: () => { n = i; draw(); } })));
    draw();
    openDialog({ title: `Rate your chat with ${r.mentor.name}`, body: h("div", { class: "bt-form" }, row, lab("Comment", text)), actions: [{ label: "Not now" }, { label: "Send rating", kind: "primary", onClick: async () => { const x = await postJson(`/api/biz/mentors/requests/${r.id}/rate`, { rating: n, body: text.value }); ctx.toast?.(x.message); refresh(); } }] });
  };
  async function meTab(box) {
    const d = await getJson("/api/biz/mentors/me");
    const p = d.profile || { topics: [], blurb: "", availability: "", active: true };
    const topics = input(200, p.topics.join(", "), "e.g. redstone, shops, marketing"), blurb = area(200, p.blurb, 3, "A sentence about how you can help"), avail = input(80, p.availability, "e.g. Weekday evenings");
    const err = h("p", { class: "bt-err", role: "alert" });
    const save = btn(d.profile ? "Save" : "List me as a mentor", async (e) => { await act(e.currentTarget, async () => { const r = await postJson("/api/biz/mentors/profile", { topics: topics.value, blurb: blurb.value, availability: avail.value, active: true }); ctx.toast?.(r.message); meTab(box); }, { errBox: err }); }, "primary");
    const hide = d.profile?.active ? btn("Hide me for now", async (e) => { await act(e.currentTarget, async () => { const r = await postJson("/api/biz/mentors/profile", { active: false }); ctx.toast?.(r.message); meTab(box); }, { errBox: err }); }, "ghost") : null;
    box.replaceChildren(h("div", { class: "bt-card" }, h("h3", {}, "Become a mentor", " ", h("small", { text: d.rating ? `${d.rating.avg.toFixed(1)} stars from ${d.rating.n} chats` : "Share what you know" })),
      d.profile && !d.profile.active ? h("p", { class: "bt-empty", text: "You're hidden from the mentor list. Save to show up again." }) : null,
      h("div", { class: "bt-form" }, lab(`Topics you can help with (up to ${d.limits.topics}, separated by commas)`, topics), lab("About you", blurb), lab("When are you usually free?", avail), err, h("div", { class: "bt-row end" }, hide, save))));
  }
  return go("find");
}

// ---------- 9: co-founder finder ----------
export function mountCofounders(el, ctx = {}) {
  const f = { role: "", commitment: "", skill: "", q: "" };
  const go = (id) => tabs(el, [["browse", "Browse", browse], ["card", "My card", mine]], id);
  async function browse(box) {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const d = await getJson(`/api/biz/cofounders${qs ? `?${qs}` : ""}`);
    const sel = (label, key, opts) => { const s = h("select", { class: "input", "aria-label": label }, h("option", { value: "", text: label }), opts.map((o) => h("option", { value: o, text: o }))); s.value = f[key]; s.addEventListener("change", () => { f[key] = s.value; browse(box).catch((e) => box.replaceChildren(errorBox(e))); }); return s; };
    const q = h("input", { class: "input", type: "search", placeholder: "Search people", value: f.q, maxlength: 40, "aria-label": "Search people" });
    q.addEventListener("change", () => { f.q = q.value; browse(box).catch((e) => box.replaceChildren(errorBox(e))); });
    const cards = d.people.map((p) => h("article", { class: "bt-person col" },
      h("div", { class: "bt-person-top" }, h("div", { class: "bt-avatar", "aria-hidden": "true", text: p.name.slice(0, 1).toUpperCase() }), h("div", {}, h("h4", { text: p.name }), h("p", { class: "bt-muted", text: `Can give ${p.commitment}` }))),
      h("p", {}, h("b", { text: "Brings: " }), p.bring), h("p", {}, h("b", { text: "Looking for: " }), p.looking),
      h("div", { class: "bt-tags" }, [...p.roles.map((r) => h("span", { class: "bt-tag role", text: r })), ...p.skills.map((s) => h("span", { class: "bt-tag", text: cap(s) }))]),
      btn("Say hi", () => hiDialog(p), "primary", { disabled: !d.linked })));
    box.replaceChildren(h("div", { class: "bt-card" }, h("h3", {}, "Find a co-founder", " ", h("small", { text: "People looking to start something together" })),
      h("div", { class: "bt-filterbar" }, q, sel("Any role", "role", d.roles), sel("Any commitment", "commitment", d.commitments)),
      cards.length ? h("div", { class: "bt-grid" }, cards) : empty("No cards match. Clear a filter, or add your own card so others can find you.")));
  }
  const hiDialog = (p) => {
    const body = area(200, "", 3, `Hi ${p.name}, I liked your card because...`);
    openDialog({ title: `Say hi to ${p.name}`, body: h("div", { class: "bt-form" }, h("p", { class: "bt-muted", text: "Keep it short and friendly. You can say hi to 5 people a day." }), lab("Your message", body)),
      actions: [{ label: "Cancel" }, { label: "Send hello", kind: "primary", onClick: async () => { const r = await postJson(`/api/biz/cofounders/${encodeURIComponent(p.xuid)}/hello`, { body: body.value }); ctx.toast?.(r.message); } }] });
  };
  async function mine(box) {
    let d; try { d = await getJson("/api/biz/cofounders/me"); } catch (e) { box.replaceChildren(errorBox(e)); return; }
    const p = d.profile || { bring: "", looking: "", roles: [], skills: [], commitment: "part-time", active: true };
    const roles = new Set(p.roles); const bring = area(300, p.bring, 3, "Skills, time, money, contacts..."), looking = area(300, p.looking, 3, "The kind of partner you want"), skills = input(200, p.skills.join(", "), "e.g. redstone, design, selling");
    const roleBox = h("div", { class: "bt-filters" }), draw = () => roleBox.replaceChildren(...["Builder", "Designer", "Marketer", "Finance", "Operator", "Developer", "Writer", "Sales"].map((r) => h("button", { type: "button", class: "bt-pill", "aria-pressed": String(roles.has(r)), text: r, onclick: () => { roles.has(r) ? roles.delete(r) : roles.add(r); draw(); } })));
    draw();
    const commit = h("select", { class: "input" }, ["a few hours a week", "part-time", "full-time", "weekends"].map((c) => h("option", { value: c, text: c }))); commit.value = p.commitment;
    const err = h("p", { class: "bt-err", role: "alert" });
    const save = btn(d.profile ? "Save my card" : "Publish my card", async (e) => { await act(e.currentTarget, async () => { const r = await postJson("/api/biz/cofounders/profile", { bring: bring.value, looking: looking.value, roles: [...roles], skills: skills.value, commitment: commit.value, active: true }); ctx.toast?.(r.message); mine(box); }, { errBox: err }); }, "primary");
    const hide = d.profile?.active ? btn("Hide my card", async (e) => { await act(e.currentTarget, async () => { const r = await postJson("/api/biz/cofounders/profile", { active: false }); ctx.toast?.(r.message); mine(box); }, { errBox: err }); }, "ghost") : null;
    const hellos = d.hellos.map((x) => h("li", { class: "bt-hello" }, h("div", { class: "bt-chat-top" }, h("b", { text: x.name }), h("time", { class: "bt-muted", text: when(x.at) })), h("p", { text: x.body }),
      h("div", { class: "bt-row" }, h("span", { class: "bt-muted", text: "Reply by direct message on the main site." }), btn("Dismiss", async (e) => { await act(e.currentTarget, async () => { await postJson(`/api/biz/cofounders/hellos/${x.id}/dismiss`, {}); mine(box); }, { toast: ctx.toast }); }, "ghost"))));
    box.replaceChildren(
      d.hellos.length ? h("div", { class: "bt-card" }, h("h3", {}, "People who said hi", " ", h("small", { text: String(d.hellos.length) })), h("ul", { class: "bt-chats" }, hellos)) : null,
      h("div", { class: "bt-card" }, h("h3", { text: "My co-founder card" }), p.active ? null : h("p", { class: "bt-empty", text: d.profile ? "Your card is hidden. Save it to show it again." : "Tell people what you bring and what you're looking for." }),
        h("div", { class: "bt-form" }, lab("What I bring", bring), lab("What I'm looking for", looking), h("div", { class: "bt-field" }, h("span", { text: "Roles I could take" }), roleBox), lab("My skills (commas)", skills), lab("How much time can I give?", commit), err, h("div", { class: "bt-row end" }, hide, save))));
  }
  return go("browse");
}

// ---------- 10: hiring fair ----------
export function mountFair(el, ctx = {}) {
  el.replaceChildren(skeleton());
  const stateText = { live: "Live now", scheduled: "Starts soon", ended: "Ended", cancelled: "Cancelled" };
  const range = (f) => `${when(f.startsAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} to ${when(f.endsAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`;
  async function list() {
    let d; try { d = await getJson("/api/biz/fairs"); } catch (e) { el.replaceChildren(errorBox(e, list)); return; }
    const pick = d.fairs.find((f) => f.state === "live") || d.fairs.find((f) => f.state === "scheduled");
    if (pick && !ctx.arg) return view(pick.id, d);
    if (ctx.arg) return view(ctx.arg, d);
    el.replaceChildren(h("div", { class: "bt" }, h("div", { class: "bt-card" }, h("h3", {}, "Hiring fairs", d.canManage ? btn("Schedule a fair", () => createDialog(), "primary") : null), empty("No fair is planned right now. Check back soon."))));
  }
  async function view(id, listData) {
    let d; try { d = await getJson(`/api/biz/fairs/${encodeURIComponent(id)}`); } catch (e) { el.replaceChildren(errorBox(e, () => view(id, listData))); return; }
    const f = d.fair, live = f.state === "live", open = live || f.state === "scheduled";
    const parts = d.participants.map((p) => h("article", { class: "bt-person col" },
      h("div", { class: "bt-person-top" }, h("div", { class: "bt-avatar sq", "aria-hidden": "true", text: p.emoji || p.name.slice(0, 1).toUpperCase() }), h("div", {}, h("h4", {}, h("a", { href: `#/c/${p.companyId}`, text: p.name }), " ", h("small", { text: p.ticker })), h("p", { class: "bt-muted", text: cap(p.industry) }))),
      p.pitch ? h("p", { text: p.pitch }) : null,
      h("ul", { class: "bt-roles" }, p.roles.map((r) => h("li", {}, h("span", { text: r.title }), r.wage ? h("small", { text: `${money(r.wage / 100)} / pay` }) : null)))));
    const mineBlock = d.mine.length && open ? h("div", { class: "bt-card" }, h("h3", { text: "Your companies" }), ...d.mine.map((c) => companyRow(c, f))) : null;
    const talentBtn = open && d.linked ? btn(d.talentJoined ? "Leave the fair" : "I'm looking for work", async (e) => { await act(e.currentTarget, async () => { const r = await postJson(`/api/biz/fairs/${f.id}/talent`, { join: !d.talentJoined }); ctx.toast?.(r.message); view(id, listData); }, { toast: ctx.toast }); }, d.talentJoined ? "ghost" : "primary") : null;
    el.replaceChildren(h("div", { class: "bt" },
      h("div", { class: `bt-fairhead st-${f.state}` }, h("div", {}, h("span", { class: "bt-tag live", text: stateText[f.state] }), h("h2", { text: f.title }), h("p", { text: f.blurb || "Companies show their open roles. Talent gets a Fair badge while it runs." }), h("p", { class: "bt-muted", text: range(f) })),
        h("div", { class: "bt-row" }, talentBtn, d.canManage ? btn("Schedule another", () => createDialog(), "secondary") : null, d.canManage && f.state !== "ended" ? btn("Cancel this fair", async (e) => { if (!confirm("Cancel this fair for everyone?")) return; await act(e.currentTarget, async () => { await postJson(`/api/biz/fairs/${f.id}/cancel`, {}); ctx.toast?.("Fair cancelled."); ctx.arg = ""; list(); }, { toast: ctx.toast }); }, "ghost") : null)),
      mineBlock,
      h("div", { class: "bt-card" }, h("h3", {}, "Companies hiring", " ", h("small", { text: String(d.participants.length) })), parts.length ? h("div", { class: "bt-grid" }, parts) : empty(open ? "No company has joined yet." : "No companies took part.")),
      h("div", { class: "bt-card" }, h("h3", {}, "Talent at the fair", " ", h("small", { text: String(d.talentCount) })), d.talent.length ? h("div", { class: "bt-tags" }, d.talent.map((t) => h("a", { class: "bt-tag link", href: `#/talent/${encodeURIComponent(t.xuid)}`, text: t.name }))) : empty("Nobody yet. Be the first."))));
  }
  const companyRow = (c, f) => {
    const picked = new Set(c.jobIds), pitch = input(140, c.pitch, "A line to catch their eye"), err = h("p", { class: "bt-err", role: "alert" });
    const jobs = h("div", { class: "bt-filters" }), draw = () => jobs.replaceChildren(...c.jobs.map((j) => h("button", { type: "button", class: "bt-pill", "aria-pressed": String(picked.has(j.id)), text: j.title, onclick: () => { if (picked.has(j.id)) picked.delete(j.id); else if (picked.size < 3) picked.add(j.id); draw(); } })));
    draw();
    return h("div", { class: "bt-corow" }, h("div", { class: "bt-chat-top" }, h("b", { text: `${c.name} (${c.ticker})` }), c.joined ? h("span", { class: "bt-tag live", text: "Taking part" }) : null),
      c.jobs.length ? h("div", { class: "bt-form" }, h("div", { class: "bt-field" }, h("span", { text: "Feature up to 3 open roles" }), jobs), lab("Pitch", pitch), err,
        h("div", { class: "bt-row" }, btn(c.joined ? "Update entry" : "Join the fair", async (e) => { await act(e.currentTarget, async () => { const r = await postJson(`/api/biz/fairs/${f.id}/join`, { companyId: c.id, jobIds: [...picked], pitch: pitch.value }); ctx.toast?.(r.message); view(f.id); }, { errBox: err }); }, "primary"),
          c.joined ? btn("Leave", async (e) => { await act(e.currentTarget, async () => { await postJson(`/api/biz/fairs/${f.id}/leave`, { companyId: c.id }); view(f.id); }, { errBox: err }); }, "ghost") : null)) : h("p", { class: "bt-muted", text: "Post an open job first, then you can feature it here." }));
  };
  const createDialog = () => {
    const title = input(60, "", "e.g. Spring Hiring Fair"), blurb = area(200, "", 2, "One or two lines for the fair page");
    const s = new Date(Date.now() + 24 * 3600e3), e = new Date(s.getTime() + 48 * 3600e3);
    const sI = input(20, localInput(s), "", "datetime-local"), eI = input(20, localInput(e), "", "datetime-local");
    openDialog({ title: "Schedule a hiring fair", body: h("div", { class: "bt-form" }, lab("Title", title), lab("About", blurb), h("div", { class: "bt-two" }, lab("Starts", sI), lab("Ends", eI)), h("p", { class: "bt-muted", text: "Times are in your time zone. A fair lasts 1 hour to 14 days." })),
      actions: [{ label: "Cancel" }, { label: "Schedule", kind: "primary", onClick: async () => { const r = await postJson("/api/biz/fairs", { title: title.value, blurb: blurb.value, startsAt: new Date(sI.value).toISOString(), endsAt: new Date(eI.value).toISOString() }); ctx.toast?.(r.message); ctx.arg = String(r.id); list(); } }] });
  };
  list();
}

// ---------- 11: trending skills ----------
function sparkline(values) {
  const w = 84, hgt = 26, max = Math.max(1, ...values), step = w / Math.max(1, values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(hgt - 3 - (v / max) * (hgt - 6)).toFixed(1)}`);
  const s = h("span", { class: "bt-spark", role: "img", "aria-label": `Last ${values.length} weeks: ${values.join(", ")}` });
  s.innerHTML = `<svg viewBox="0 0 ${w} ${hgt}" width="${w}" height="${hgt}" aria-hidden="true"><polyline points="${pts.join(" ")}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${pts[pts.length - 1].split(",")[0]}" cy="${pts[pts.length - 1].split(",")[1]}" r="2.6" fill="currentColor"/></svg>`;
  return s;
}
export async function mountTrendingSkills(el, ctx = {}) {
  el.replaceChildren(skeleton());
  const load = async () => {
    try {
      const d = await getJson("/api/biz/trending");
      const rows = d.skills.map((s) => h("li", { class: "bt-trend" },
        h("span", { class: "bt-rank bt-num", text: String(s.rank) }), h("span", { class: "bt-trend-name", text: cap(s.skill) }),
        h("span", { class: `bt-move ${s.move}`, title: s.move === "new" ? "New this week" : s.move === "same" ? "Same place as last week" : `Was #${s.prevRank} last week` },
          s.move === "up" ? icon("up") : s.move === "down" ? icon("down") : null, h("span", { text: s.move === "new" ? "New" : s.move === "same" ? "–" : String(Math.abs(s.prevRank - s.rank)) })),
        sparkline(s.spark), h("span", { class: "bt-num bt-count", text: `${s.n}`, title: "Mentions in the last 7 days" })));
      el.replaceChildren(h("div", { class: "bt" }, h("div", { class: "bt-card" }, h("h3", {}, "Trending skills", " ", h("small", { text: "Last 7 days" })), rows.length ? h("ol", { class: "bt-trends" }, rows) : empty("Not enough activity yet. Skills show up here as people post projects and profiles."))));
    } catch (e) { el.replaceChildren(errorBox(e, load)); }
  };
  load();
}
