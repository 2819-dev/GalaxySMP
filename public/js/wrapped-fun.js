// The things you can tap in Galaxy Wrapped: XP orbs, the hotbar and XP bar, advancement pop-ups, and four little games
// (mine a block, open a chest, craft your player type, a quiz with a creeper). Everything is made with h() and textContent.
// Each game gets `ctx` from wrapped.js: { fx, sfx, centerOf(el), xp(n, el), later(fn, ms), every(fn, ms), reveal(), shake(), flash(strong) }.
import { h } from "/js/dialog.js";
import { sprite, spriteEl, isoBlock, blockColors } from "/js/wrapped-mc.js";

// the icon names the slides use -> little pictures
const MAP = { pickaxe: "pickaxe", bricks: "bricks", castle: "bricks", sword: "sword", coins: "coin", chat: "chat", moon: "moon", sun: "sun", map: "globe", flame: "flame", calendar: "clock", users: "steve", paw: "paw", trophy2: "trophy", sparkles: "star", star: "star" };
export const spriteFor = (name) => MAP[name] || "star";
export const mcIcon = (name, size = 52) => spriteEl(spriteFor(name), size);

// ---------------------------------------------------------------- hotbar + XP bar (bottom of the screen)
export class Hud {
  constructor() {
    this.level = 0; this.xp = 0; this.total = 0;
    this.lvl = h("span", { class: "wr-hud-lvl", "aria-hidden": "true" });
    this.fill = h("i");
    this.bar = h("div", { class: "wr-hud-xp", role: "progressbar", "aria-label": "Your XP", "aria-valuemin": "0", "aria-valuemax": "100" }, this.fill);
    this.slots = h("div", { class: "wr-hotbar", role: "toolbar", "aria-label": "Jump to a part of your recap" });
    this.tip = h("span", { class: "wr-hud-tip", text: "Tap the green orbs for XP!" });
    this.el = h("div", { class: "wr-hud" }, this.tip, this.lvl, this.bar, this.slots);
    this.items = [];
    this.draw();
  }
  need(level = this.level) { return 6 + level * 3; }
  draw() {
    const pct = Math.round((this.xp / this.need()) * 100);
    this.fill.style.width = `${pct}%`;
    this.bar.setAttribute("aria-valuenow", String(pct));
    this.bar.setAttribute("aria-valuetext", `Level ${this.level}, ${pct}%`);
    this.lvl.textContent = this.level ? String(this.level) : "";
  }
  add(n) {
    this.xp += n; this.total += n;
    this.tip.remove();
    let up = false;
    while (this.xp >= this.need()) { this.xp -= this.need(); this.level++; up = true; }
    this.draw();
    if (up) { this.lvl.classList.remove("up"); void this.lvl.offsetWidth; this.lvl.classList.add("up"); }
    return up;
  }
  // list: [{ index (slide), icon (picture name), label }], always 9 slots
  setSlots(list, onPick) {
    this.items = list;
    this.slots.replaceChildren(...Array.from({ length: 9 }, (_, k) => {
      const it = list[k];
      if (!it) return h("span", { class: "wr-slot empty" });
      return h("button", { class: "wr-slot", type: "button", "aria-label": it.label, title: it.label, onclick: (e) => { e.stopPropagation(); onPick(it.index); } }, spriteEl(it.icon, 28));
    }));
  }
  // highlight the slot of the part we're in
  select(slide) {
    let at = -1;
    this.items.forEach((it, k) => { if (it.index <= slide) at = k; });
    [...this.slots.children].forEach((el, k) => { el.classList.toggle("sel", k === at); if (k === at) el.setAttribute("aria-current", "true"); else el.removeAttribute("aria-current"); });
  }
  target() { const r = this.bar.getBoundingClientRect(); return [r.left + r.width * 0.5, r.top + r.height / 2]; }
}

// ---------------------------------------------------------------- "Advancement made!" pop-up
export function advancement(layer, { title, desc, icon }) {
  layer.querySelectorAll(".wr-adv").forEach((x) => x.remove());
  const el = h("div", { class: "wr-adv", role: "status" },
    h("span", { class: "wr-adv-ic" }, spriteEl(icon || "star", 32)),
    h("span", { class: "wr-adv-tx" }, h("small", { text: "Advancement made!" }), h("b", { text: title }), desc ? h("em", { text: desc }) : null));
  layer.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in")));
  setTimeout(() => el.classList.remove("in"), 3700);
  setTimeout(() => el.remove(), 4300);
}

// ---------------------------------------------------------------- XP orbs you can tap
export function makeOrb(onCollect) {
  const x = 9 + Math.random() * 82, y = 16 + Math.random() * 54;
  const b = h("button", { class: "wr-orb", type: "button", "aria-label": "Collect XP", style: `left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--d:${(Math.random() * 2).toFixed(2)}s` }, spriteEl("xp", 34));
  b.addEventListener("click", (e) => { e.stopPropagation(); if (b.dataset.got) return; b.dataset.got = "1"; onCollect(b); });
  return b;
}

// ---------------------------------------------------------------- game 1: mine a block
export function mineSlide(ctx, { kicker, title = "Mine your blocks", block = "diamond", loot = "diamond" }) {
  const STAGES = 10;
  let stage = 0, broken = false, lastTap = Date.now();
  const frames = new Map();
  const frame = (s) => { if (!frames.has(s)) frames.set(s, isoBlock(block, 160, s)); return frames.get(s); };
  const cv = document.createElement("canvas");
  cv.width = 160; cv.height = 160; cv.className = "mc-pic"; cv.style.cssText = "width:176px;height:176px";
  const draw = () => { const g = cv.getContext("2d"); g.clearRect(0, 0, 160, 160); g.drawImage(frame(stage), 0, 0); };
  draw();
  const hint = h("span", { class: "wr-hint", text: "Tap to mine!" });
  const btn = h("button", { class: "wr-mine", type: "button", "aria-label": "Mine the block: tap it 10 times" }, cv);
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
  const meter = h("div", { class: "wr-meter", "aria-hidden": "true" }, ...Array.from({ length: STAGES }, () => h("i")));
  const box = h("div", { class: "wr-act" }, btn, meter, hint);
  function hit() {
    if (broken) return;
    stage = Math.min(STAGES, stage + 1); lastTap = Date.now();
    ctx.sfx.pick(stage);
    draw();
    meter.children[stage - 1]?.classList.add("on");
    hint.classList.add("gone");
    btn.classList.remove("hit"); void btn.offsetWidth; btn.classList.add("hit");
    const [x, y] = ctx.centerOf(cv);
    ctx.fx.chips(x, y, blockColors(block), 3 + (stage >> 1));
    if (stage >= STAGES) smash(x, y);
  }
  function smash(x, y) {
    broken = true;
    ctx.sfx.breakBlock(); ctx.flash();
    ctx.fx.chips(x, y, blockColors(block), 30, 560); ctx.fx.burst(x, y, 12, { power: 420 });
    btn.classList.add("broken");
    box.append(h("span", { class: "wr-drop" }, spriteEl(loot, 56)));
    ctx.xp(8, btn);
    ctx.later(() => ctx.reveal(), 800);
  }
  btn.addEventListener("click", (e) => { e.stopPropagation(); ctx.sfx.unlock(); hit(); });
  ctx.every(() => { if (!broken && Date.now() - lastTap > 3500) hint.classList.remove("gone"); }, 600);
  ctx.later(() => ctx.every(hit, 260), 10000);          // nobody tapping? the block gets mined for you
  return [kicker, h("h2", { class: "wr-h", text: title }), box];
}

// ---------------------------------------------------------------- game 2: open a chest
export function chestSlide(ctx, { kicker, title = "Open the chest" }) {
  let opened = false;
  const cv = document.createElement("canvas");
  cv.width = 16; cv.height = 16; cv.className = "mc-pic"; cv.style.cssText = "width:136px;height:136px";
  const show = (name) => { const g = cv.getContext("2d"); g.clearRect(0, 0, 16, 16); g.drawImage(sprite(name), 0, 0); };
  show("chest");
  const hint = h("span", { class: "wr-hint", text: "Tap to open!" });
  const btn = h("button", { class: "wr-chest", type: "button", "aria-label": "Open the chest" }, cv);
  const box = h("div", { class: "wr-act" }, btn, hint);
  function open() {
    if (opened) return;
    opened = true; hint.classList.add("gone");
    ctx.sfx.unlock(); ctx.sfx.chest();
    btn.classList.add("opening");
    ctx.later(() => {
      show("chestopen"); btn.classList.remove("opening"); btn.classList.add("open");
      const [x, y] = ctx.centerOf(cv);
      ctx.fx.burst(x, y - 20, 34, { power: 460 }); ctx.flash();
      ["trophy", "star", "diamond", "emerald", "xp", "coin"].forEach((name, k) => {
        const a = (-Math.PI / 2) + (k - 2.5) * 0.42;
        const el = h("span", { class: "wr-loot", style: `--dx:${Math.round(Math.cos(a) * 120)}px;--dy:${Math.round(Math.sin(a) * 150)}px;--n:${k}` }, spriteEl(name, 40));
        box.append(el); ctx.later(() => el.remove(), 1800);
      });
      ctx.xp(6, btn);
      ctx.later(() => ctx.reveal(), 1300);
    }, 800);
  }
  btn.addEventListener("click", (e) => { e.stopPropagation(); open(); });
  ctx.later(open, 9000);
  return [kicker, h("h2", { class: "wr-h", text: title }), box];
}

// ---------------------------------------------------------------- game 3: craft your player type
export function craftSlide(ctx, { kicker, title = "Craft your player type", items, result }) {
  const placed = new Set();
  const slots = Array.from({ length: 9 }, () => h("span", { class: "wr-cslot" }));
  const out = h("span", { class: "wr-cslot out" });
  const table = h("div", { class: "wr-craft", "aria-hidden": "true" }, h("div", { class: "wr-cgrid" }, ...slots), h("span", { class: "wr-carrow" }), out);
  const hint = h("span", { class: "wr-hint", text: "Tap the items to craft!" });
  const put = (n, b) => {
    if (placed.has(n)) return;
    placed.add(n); hint.classList.add("gone");
    ctx.sfx.unlock(); ctx.sfx.place();
    b.disabled = true; b.classList.add("used");
    const slot = slots[[1, 4, 7][n]];
    slot.replaceChildren(spriteEl(items[n].sprite, 34)); slot.classList.add("full");
    if (placed.size === items.length) craft();
  };
  const inv = h("div", { class: "wr-inv" }, ...items.map((it, n) => {
    const b = h("button", { class: "wr-item", type: "button", "aria-label": `Put ${it.label} in the crafting table` }, spriteEl(it.sprite, 40), h("small", { text: it.label }));
    b.addEventListener("click", (e) => { e.stopPropagation(); put(n, b); });
    return b;
  }));
  function craft() {
    ctx.later(() => {
      ctx.sfx.craft();
      out.replaceChildren(spriteEl(result, 44)); out.classList.add("full", "ready");
      const [x, y] = ctx.centerOf(out);
      ctx.fx.pop(x, y); ctx.fx.burst(x, y, 20, { power: 320 }); ctx.xp(6, out);
      ctx.later(() => { ctx.fx.cannons(); ctx.reveal(); }, 1000);
    }, 400);
  }
  ctx.later(() => ctx.every(() => { const n = items.findIndex((_, k) => !placed.has(k)); if (n >= 0) put(n, inv.children[n]); }, 650), 9500);
  return [kicker, h("h2", { class: "wr-h", text: title }), h("div", { class: "wr-act" }, table, inv, hint)];
}

// ---------------------------------------------------------------- game 4: a quiz (a wrong answer wakes a creeper)
export function quizSlide(ctx, { kicker, title, options, answer }) {
  let done = false, tries = 0, bombed = false;
  const note = h("p", { class: "wr-hint wr-quiz-note", "aria-live": "polite" });
  const buttons = options.map((label, n) => {
    const b = h("button", { class: "wr-choice", type: "button", text: label });
    b.addEventListener("click", (e) => { e.stopPropagation(); ctx.sfx.unlock(); pick(n, b); });
    return b;
  });
  const box = h("div", { class: "wr-act" }, h("div", { class: "wr-choices" }, ...buttons), note);
  function pick(n, b) {
    if (done) return;
    if (n === answer) {
      done = true; b.classList.add("right"); buttons.forEach((x) => { x.disabled = true; });
      ctx.sfx.right(); ctx.fx.burst(...ctx.centerOf(b), 30); ctx.xp(tries ? 3 : 6, b);
      note.textContent = tries ? "Got it!" : "Right first time!";
      ctx.later(() => ctx.reveal(), 1000);
      return;
    }
    tries++; b.classList.add("wrong"); b.disabled = true;
    if (bombed) { ctx.sfx.wrong(); note.textContent = "Not that one."; return; }
    bombed = true;
    const face = h("div", { class: "wr-creeper", "aria-hidden": "true" }, spriteEl("creeper", 112), h("b", { text: "Ssss…" }));
    box.append(face); ctx.sfx.hiss(); note.textContent = "Uh oh…";
    ctx.later(() => {
      ctx.sfx.boom(); ctx.shake(); ctx.flash(true);
      ctx.fx.burst(...ctx.centerOf(face), 44, { power: 560, cols: ["#ffb12e", "#ff6a10", "#555a66", "#8a8f9c", "#ffe27a", "#5ad055"] });
      face.remove(); note.textContent = "Boom! Not quite. Try another one.";
    }, 1000);
  }
  ctx.later(() => { if (done) return; done = true; buttons.forEach((x, k) => { x.disabled = true; if (k === answer) x.classList.add("right"); }); note.textContent = "Here's the answer…"; ctx.later(() => ctx.reveal(), 900); }, 16000);
  return [kicker, h("h2", { class: "wr-h", text: title }), box];
}
