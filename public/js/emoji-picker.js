// The emoji picker: a small window with a search box, tabs for each group, your recent emoji and the server's
// own emoji. Used by the smile button next to the message box, the "+" menu, direct messages and reactions.
//   openEmojiPicker(anchor, { onPick })   onPick gets "😀" or ":custom_name:"
//   insertEmoji(input, text)              puts it into a message box at the cursor
//   attachEmojiSuggest(input)             ":smi" in a message box offers matching emoji (Tab/Enter picks)
import { icon } from "/js/site.js";
import { customEmoji, emojiNode } from "/js/markdown.js";
import { EMOJI_GROUPS, findEmoji } from "/js/emoji-data.js";

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// ---------- recent emoji (kept in this browser) ----------
const KEY = "gx_emoji_recent";
function recent() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string").slice(0, 24) : [];
  } catch { return []; }
}
function remember(value) {
  try { localStorage.setItem(KEY, JSON.stringify([value, ...recent().filter((x) => x !== value)].slice(0, 24))); } catch { /* private mode */ }
}

const customName = (v) => /^:([a-z0-9_]{2,24}):$/.exec(v)?.[1] || null;

// One emoji button (a standard emoji or a server emoji)
function emojiButton(value, label, pick) {
  const b = el("button", "ep-emoji");
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  const name = customName(value);
  if (name) {
    const node = emojiNode(name);
    if (!node) return null;
    b.append(node);
  } else b.textContent = value;
  b.addEventListener("click", (e) => pick(value, e));
  return b;
}

// Puts an emoji into a message box where the cursor is. Server emoji get a space after them so you can keep typing.
export function insertEmoji(input, value) {
  const at = input.selectionStart ?? input.value.length;
  const before = input.value.slice(0, at), after = input.value.slice(input.selectionEnd ?? at);
  const add = customName(value) ? `${before && !/\s$/.test(before) ? " " : ""}${value} ` : value;
  if (input.maxLength > 0 && before.length + add.length + after.length > input.maxLength) return false;
  input.value = before + add + after;
  input.focus();
  input.selectionStart = input.selectionEnd = before.length + add.length;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

let openPicker = null;
export function closeEmojiPicker() { openPicker?.close(); }

export function openEmojiPicker(anchor, { onPick, keepOpen = false } = {}) {
  const wasOpenFor = openPicker?.anchor;
  closeEmojiPicker();
  if (wasOpenFor === anchor) return;   // a second click on the same button closes it

  const phone = matchMedia("(max-width: 640px)").matches;
  const root = el("div", "ep" + (phone ? " ep-sheet" : ""));
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Emoji");
  const search = el("input", "ep-search");
  search.type = "search";
  search.placeholder = "Search emoji";
  search.autocomplete = "off";
  search.setAttribute("aria-label", "Search emoji");
  const tabs = el("div", "ep-tabs");
  tabs.setAttribute("role", "tablist");
  const body = el("div", "ep-body");

  const pick = (value, e) => {
    remember(value);
    onPick(value);
    if (!(keepOpen || e?.shiftKey)) close();
  };

  const sections = [];   // { id, label, icon, build }
  const draw = (heading, values) => {
    const wrap = el("section", "ep-sec");
    wrap.append(el("h4", "", heading));
    const grid = el("div", "ep-grid");
    for (const [value, label] of values) { const b = emojiButton(value, label, pick); if (b) grid.append(b); }
    if (!grid.children.length) return null;
    wrap.append(grid);
    return wrap;
  };

  function drawSections() {
    body.replaceChildren();
    tabs.replaceChildren();
    const all = [];
    const rec = recent().filter((v) => !customName(v) || emojiNode(customName(v)));
    if (rec.length) all.push({ id: "recent", label: "Recent", glyph: "🕘", node: draw("Recent", rec.map((v) => [v, v])) });
    const custom = customEmoji();
    if (custom.length) all.push({ id: "server", label: "GalaxySMP", icon: "sparkles", node: draw("GalaxySMP emoji", custom.map((c) => [`:${c.name}:`, `:${c.name}:`])) });
    for (const g of EMOJI_GROUPS) all.push({ id: g.id, label: g.label, glyph: g.icon, node: draw(g.label, g.items.map((e) => [e.char, `${e.name.replace(/_/g, " ")}`])) });
    for (const s of all) {
      if (!s.node) continue;
      s.node.id = `ep-${s.id}`;
      body.append(s.node);
      const t = el("button", "ep-tab");
      t.type = "button";
      t.title = s.label;
      t.setAttribute("aria-label", s.label);
      if (s.icon) t.innerHTML = icon(s.icon); else t.textContent = s.glyph;
      t.addEventListener("click", () => { search.value = ""; showResults(""); body.scrollTo({ top: s.node.offsetTop, behavior: "smooth" }); });
      tabs.append(t);
    }
  }

  const showResults = (q) => {
    const text = q.trim().toLowerCase().replace(/^:|:$/g, "");
    root.classList.toggle("ep-searching", Boolean(text));
    if (!text) { if (!body.querySelector(".ep-sec")) drawSections(); body.querySelector(".ep-found")?.remove(); return; }
    const customHits = customEmoji().filter((c) => c.name.includes(text.replace(/ /g, "_"))).map((c) => [`:${c.name}:`, `:${c.name}:`]);
    const hits = findEmoji(text, 80).map((e) => [e.char, e.name.replace(/_/g, " ")]);
    body.querySelector(".ep-found")?.remove();
    const found = draw(`Results for “${q.trim()}”`, [...customHits, ...hits]) || el("p", "ep-none", "No emoji found. Try another word.");
    found.classList.add("ep-found");
    body.append(found);
  };
  search.addEventListener("input", () => showResults(search.value));
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); body.querySelector(".ep-found .ep-emoji")?.click(); }
  });

  drawSections();
  root.append(search, tabs, body);

  // where it goes: next to the button on a computer, a sheet from the bottom on a phone
  let scrim = null;
  if (phone) {
    scrim = el("div", "ep-scrim");
    scrim.addEventListener("click", () => close());
    document.body.append(scrim);
    document.body.append(root);
  } else {
    document.body.append(root);
    const r = anchor.getBoundingClientRect();
    const w = root.offsetWidth, h = root.offsetHeight;
    const left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8));
    const above = r.top > h + 16 || r.top > innerHeight - r.bottom;
    const top = above ? Math.max(8, r.top - h - 8) : Math.min(innerHeight - h - 8, r.bottom + 8);
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
  }

  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); anchor.focus?.(); } };
  const onDoc = (e) => { if (!root.contains(e.target) && !anchor.contains(e.target)) close(); };
  const close = () => {
    root.remove(); scrim?.remove();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onDoc, true);
    if (openPicker?.root === root) openPicker = null;
  };
  document.addEventListener("keydown", onKey, true);
  setTimeout(() => document.addEventListener("pointerdown", onDoc, true), 0);
  openPicker = { root, anchor, close };
  if (!phone) search.focus();
}

// ---------- ":smi" suggestions while typing ----------
export function attachEmojiSuggest(input) {
  const box = el("div", "mention-pop emoji-suggest");
  box.setAttribute("role", "listbox");
  box.hidden = true;
  let items = [], active = 0, start = -1;

  const close = () => { box.hidden = true; items = []; start = -1; };
  const query = () => {
    const before = input.value.slice(0, input.selectionStart);
    const m = /(^|[\s(]):([a-z0-9_+]{2,24})$/i.exec(before);   // "10:30" and "https://" never match
    return m ? { at: before.length - m[2].length - 1, text: m[2].toLowerCase() } : null;
  };
  const render = () => {
    box.replaceChildren();
    items.forEach((it, i) => {
      const row = el("button", `mention-opt${i === active ? " active" : ""}`);
      row.type = "button";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(i === active));
      const face = el("span", "emoji-sug-face");
      if (it.custom) { const n = emojiNode(it.custom); if (n) face.append(n); } else face.textContent = it.char;
      row.append(face, el("span", "mention-name", `:${it.name}:`));
      row.addEventListener("mousedown", (e) => { e.preventDefault(); pick(i); });
      box.append(row);
    });
    if (items.length && !box.isConnected) input.closest("form, .dm-composer")?.before(box);   // (a DM box is not on the page yet when this is set up)
    box.hidden = !items.length;
  };
  const update = () => {
    const q = query();
    if (!q) return close();
    start = q.at;
    const mine = customEmoji().filter((c) => c.name.toLowerCase().includes(q.text)).slice(0, 4).map((c) => ({ custom: c.name, name: c.name }));
    const std = findEmoji(q.text, 8).map((e) => ({ char: e.char, name: e.name }));
    items = [...mine, ...std].slice(0, 8);
    active = Math.min(active, Math.max(0, items.length - 1));
    render();
  };
  const pick = (i) => {
    const it = items[i];
    if (!it || start < 0) return;
    const pos = input.selectionStart;
    const text = it.custom ? `:${it.custom}: ` : it.char;
    if (input.maxLength > 0 && input.value.length - (pos - start) + text.length > input.maxLength) { close(); return; }
    input.value = input.value.slice(0, start) + text + input.value.slice(pos);
    const caret = start + text.length;
    input.setSelectionRange(caret, caret);
    remember(it.custom ? `:${it.custom}:` : it.char);
    close();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  };

  input.addEventListener("input", () => { active = 0; update(); });
  input.addEventListener("click", update);
  input.addEventListener("blur", () => setTimeout(close, 150));
  // registered before the "Enter sends" handler, so picking an emoji doesn't send the message
  input.addEventListener("keydown", (e) => {
    if (box.hidden || !items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      render();
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      e.stopImmediatePropagation();
      pick(active);
    } else if (e.key === "Escape") {
      e.stopImmediatePropagation();
      close();
    }
  });
}
