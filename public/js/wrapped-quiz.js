// "How well do you know yourself?": the questions in Galaxy Wrapped. Each one comes just before the slide with the answer.
// A question is { kind: "pick" | "slide", id, ask, ... }; makeQuiz() gives the slide's content and calls done({ you, answer, ok }).
import { h } from "/js/dialog.js";
import { iconEl } from "/js/site.js";

const shuffle = (a) => { const b = [...a]; for (let k = b.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [b[k], b[j]] = [b[j], b[k]]; } return b; };

// two wrong choices next to the right one, taken from the closest ones so it isn't obvious
export function pickQuestion(id, ask, right, others, hint = "") {
  const wrong = [...new Set(others)].filter((x) => x && x !== right).slice(0, 3);
  return wrong.length ? { kind: "pick", id, ask, hint, answer: right, options: shuffle([right, ...wrong]) } : null;
}

export function hoursQuestion(hours) {
  const max = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000].find((m) => hours <= m * 0.8) || 10000;
  return { kind: "slide", id: "hours", ask: "How many hours did you play?", hint: "Drag to your best guess.", answer: hours, max, step: max <= 10 ? 0.5 : max <= 100 ? 1 : max / 100, unit: "hours" };
}
export const closeEnough = (guess, real) => Math.abs(guess - real) <= Math.max(1, real * 0.2);

export function makeQuiz(q, { sfx, done }) {
  let over = false;
  const note = h("p", { class: "gwr-note", "aria-live": "polite", text: q.hint || "" });
  const finish = (you, ok, text) => { over = true; note.textContent = text; note.classList.add("on"); if (ok) sfx.right(); else sfx.wrong(); done({ id: q.id, ask: q.ask, you, answer: q.answer, ok }); };

  if (q.kind === "slide") {
    const start = 0;
    const show = h("output", { class: "gwr-guess", text: start.toLocaleString("en-US") });
    const range = h("input", { class: "gwr-range", type: "range", min: "0", max: String(q.max), step: String(q.step), "aria-label": q.ask });
    range.value = String(start);
    let tick = 0;
    const paint = () => { range.style.setProperty("--f", `${(range.value / q.max) * 100}%`); show.textContent = Number(range.value).toLocaleString("en-US"); range.setAttribute("aria-valuetext", `${show.textContent} ${q.unit}`); };
    paint();
    range.addEventListener("input", () => { paint(); lock.disabled = over; const n = Math.round((range.value / q.max) * 24); if (n !== tick) { tick = n; sfx.unlock(); sfx.tick(n / 24); } });
    const lock = h("button", { class: "gwr-btn", type: "button", text: "That's my guess", onclick: () => {
      if (over) return;
      sfx.unlock(); lock.disabled = range.disabled = true;
      const v = Number(range.value), ok = closeEnough(v, q.answer);
      finish(`${v.toLocaleString("en-US")} ${q.unit}`, ok, ok ? "You know yourself!" : v > q.answer ? "Not that much." : "More than that!");
    } });
    lock.disabled = true;                 // you have to move it first, so there's no free point for the starting spot
    return [h("div", { class: "gwr-guess-row" }, show, h("span", { text: q.unit })), range, h("div", { class: "gwr-ends", "aria-hidden": "true" }, h("span", { text: "0" }), h("span", { text: q.max.toLocaleString("en-US") })), lock, note];
  }
  const buttons = q.options.map((label) => h("button", { class: "gwr-opt", type: "button", onclick: (e) => {
    if (over) return;
    sfx.unlock();
    const ok = label === q.answer;
    buttons.forEach((b, k) => { b.disabled = true; if (q.options[k] === q.answer) { b.classList.add("right"); b.append(iconEl("check")); } });
    if (!ok) e.currentTarget.classList.add("miss");
    finish(label, ok, ok ? "You know yourself!" : "Not quite.");
  } }, h("span", { text: label })));
  return [h("div", { class: `gwr-opts${q.options.length === 2 ? " two" : ""}` }, ...buttons), note];
}

export function quizTitle(right, total) {
  const r = total ? right / total : 0;
  if (r === 1) return "Inside out";
  if (r >= 0.6) return "Pretty well";
  if (r >= 0.5) return "Halfway there";
  return "You surprised yourself";
}

// Fogged glass over the answer: wipe it with a finger or the mouse. There is a button too, for keyboards.
export function fogged(content, { sfx, tint, onClear }) {
  const cv = h("canvas", { class: "gwr-fog", "aria-hidden": "true" });
  const btn = h("button", { class: "gwr-btn ghost", type: "button", text: "Clear the glass" });
  const box = h("div", { class: "gwr-fogbox" }, h("div", { class: "gwr-fogged", "aria-hidden": "true" }, content), cv);
  let g = null, last = null, seen = new Set(), over = false;
  const COLS = 12, ROWS = 8;
  const paint = () => {
    const w = box.clientWidth, ht = box.clientHeight, d = Math.min(window.devicePixelRatio || 1, 2);
    if (!w || !ht || over) return;
    cv.width = w * d; cv.height = ht * d;
    g = cv.getContext("2d"); g.scale(d, d); seen = new Set();
    g.fillStyle = tint; g.fillRect(0, 0, w, ht);
    const sheen = g.createLinearGradient(0, 0, w, ht);
    sheen.addColorStop(0, "rgba(255,255,255,.34)"); sheen.addColorStop(0.5, "rgba(255,255,255,.06)"); sheen.addColorStop(1, "rgba(255,255,255,.22)");
    g.fillStyle = sheen; g.fillRect(0, 0, w, ht);
  };
  const clear = () => {
    if (over) return;
    over = true; cv.classList.add("gone"); box.firstChild.removeAttribute("aria-hidden"); btn.remove(); sfx.reveal(); onClear();
  };
  const rub = (e) => {
    if (!g || over) return;
    const r = cv.getBoundingClientRect(), k = box.clientWidth / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k, R = Math.max(26, box.clientWidth * 0.09);
    g.globalCompositeOperation = "destination-out"; g.lineCap = "round"; g.lineWidth = R * 2; g.beginPath();
    g.moveTo(...(last || [x, y])); g.lineTo(x + 0.01, y); g.stroke(); last = [x, y];
    for (let c = 0; c < COLS; c++) for (let q = 0; q < ROWS; q++) if (Math.hypot(((c + 0.5) / COLS) * box.clientWidth - x, ((q + 0.5) / ROWS) * box.clientHeight - y) < R) seen.add(c * ROWS + q);
    if (seen.size > COLS * ROWS * 0.5) clear();
  };
  cv.addEventListener("pointerdown", (e) => { e.stopPropagation(); sfx.unlock(); cv.setPointerCapture(e.pointerId); last = null; rub(e); });
  cv.addEventListener("pointermove", (e) => { if (e.buttons || e.pointerType === "touch") rub(e); });
  btn.addEventListener("click", () => { sfx.unlock(); clear(); });
  return { box, btn, paint, clear };
}
