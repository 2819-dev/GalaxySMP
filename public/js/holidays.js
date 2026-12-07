// Jewish holiday decorations: a small gold emblem next to the logo on every page, and a greeting on the home page.
// Dates come from the Hebrew calendar built into the browser, so they're right every year without updates.
// The owner can turn this off in Control Panel > Server control. Preview any holiday with ?holiday=chanukah&night=5.

const GOLD = `<defs>
  <linearGradient id="hg-gold" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="48" y2="40"><stop offset="0" stop-color="#f8e3a3"/><stop offset=".5" stop-color="#e0b65a"/><stop offset="1" stop-color="#b8862f"/></linearGradient>
  <linearGradient id="hg-golds" gradientUnits="userSpaceOnUse" x1="0" y1="14" x2="120" y2="96"><stop offset="0" stop-color="#fbeab0"/><stop offset=".5" stop-color="#e3b95d"/><stop offset="1" stop-color="#b8862f"/></linearGradient>
  <radialGradient id="hg-flame" cx=".5" cy=".7" r=".6"><stop offset="0" stop-color="#fff6d6"/><stop offset=".55" stop-color="#ffc24a"/><stop offset="1" stop-color="#f08a24"/></radialGradient>
  <radialGradient id="hg-glow"><stop offset="0" stop-color="#ffd36a" stop-opacity=".62"/><stop offset=".5" stop-color="#ffb347" stop-opacity=".18"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>
  <linearGradient id="hg-wax" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8fa9e6"/><stop offset=".42" stop-color="#f6f9ff"/><stop offset="1" stop-color="#86a0de"/></linearGradient>
</defs>`;
const svg = (body, vb = "0 0 48 40") => `<svg viewBox="${vb}" fill="none" stroke="url(#hg-gold)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GOLD}${body}</svg>`;
const flame = (x, y, s = 1) => `<path class="hg-flame" d="M${x} ${y - 5.2 * s}c${1.9 * s} ${2.3 * s} ${2.3 * s} ${4 * s} 0 ${5.2 * s}c${-2.3 * s} ${-1.2 * s} ${-1.9 * s} ${-2.9 * s} 0 ${-5.2 * s}z" fill="url(#hg-flame)" stroke="none"/>`;

// A classic chanukiah (hanukkiah), used large on the home page and the greeting band and small next to the logo:
// a footed stem, four smoothly curved arms on each side, eight candle cups level with each other and the shamash
// raised in the middle. All eight candles are shown; only tonight's candles are lit (the newest, on the left of the lit
// group, first), and the big one's flames light up one after another.
function bigFlame(x, y, s, d, glow = true) {
  const top = y - 11 * s, mid = y - 5.5 * s, base = y - 0.8 * s;
  return `<g class="hx-fl" style="--d:${d}s">${glow ? `<circle cx="${x}" cy="${mid}" r="${12 * s}" fill="url(#hg-glow)" stroke="none"/>` : ""}
    <path d="M${x} ${top}C${x + 2 * s} ${y - 7.6 * s} ${x + 5 * s} ${y - 4.6 * s} ${x + 4.2 * s} ${y - 2.2 * s}C${x + 3.6 * s} ${base} ${x + 1.4 * s} ${base} ${x} ${base}C${x - 1.4 * s} ${base} ${x - 3.6 * s} ${base} ${x - 4.2 * s} ${y - 2.2 * s}C${x - 5 * s} ${y - 4.6 * s} ${x - 2 * s} ${y - 7.6 * s} ${x} ${top}z" fill="url(#hg-flame)" stroke="none"/>
    <path d="M${x} ${y - 7.2 * s}C${x + 1.2 * s} ${y - 5.6 * s} ${x + 2.2 * s} ${y - 3.8 * s} ${x + 1.6 * s} ${y - 2.4 * s}C${x + 1.2 * s} ${y - 1.4 * s} ${x - 1.2 * s} ${y - 1.4 * s} ${x - 1.6 * s} ${y - 2.4 * s}C${x - 2.2 * s} ${y - 3.8 * s} ${x - 1.2 * s} ${y - 5.6 * s} ${x} ${y - 7.2 * s}z" fill="#fffdf0" stroke="none"/></g>`;
}
function bigMenorah(night, small = false) {
  const xs = [12, 24, 36, 48, 72, 84, 96, 108];   // the eight candle spots, left to right
  const joins = [62, 67.5, 73, 78.5];              // where each pair of arms leaves the stem (the inner pair highest)
  const cupY = 50, cupBase = cupY + 3.4, shY = 40; // all eight cups are level; the shamash sits higher
  const cup = (x, y) => `<path d="M${x - 5.2} ${y - 0.4}h10.4l-1.9 3.8h-6.6z" fill="url(#hg-gold)" stroke="none"/>`;
  let arms = "";
  [12, 24, 36, 48].forEach((d, k) => {            // each arm is a smooth quarter-ellipse from the stem up to its cup
    const y = joins[k], ry = y - cupBase;
    arms += `<path d="M60 ${y}A${d} ${ry} 0 0 0 ${60 + d} ${cupBase}"/><path d="M60 ${y}A${d} ${ry} 0 0 1 ${60 - d} ${cupBase}"/>`;
  });
  const stem = `<path d="M60 ${shY + 3.4}V84" stroke-width="3.2"/>`;
  const foot = '<path d="M57.4 78C57.4 86 52 88.4 44 90Q41.4 90.6 41.4 92.4H78.6Q78.6 90.6 76 90C68 88.4 62.6 86 62.6 78z" fill="url(#hg-gold)" stroke="none"/>';
  const knobs = joins.map((y) => `<circle cx="60" cy="${y}" r="2.3" fill="url(#hg-gold)" stroke="none"/>`).join("");
  let cups = cup(60, shY), candles = "", flames = "";
  const cw = small ? 5.4 : 3.8, ch = 14.4;
  const wick = (x, y) => (small ? "" : `<path d="M${x} ${y}v-1.6" stroke="#6a5a3a" stroke-width="1" fill="none"/>`);
  xs.forEach((x, i) => {
    cups += cup(x, cupY);
    const lit = i >= 8 - night;
    candles += `<rect x="${x - cw / 2}" y="${cupY - ch}" width="${cw}" height="${ch + 0.4}" rx="1" fill="url(#hg-wax)" stroke="none" />${wick(x, cupY - ch)}`;
    if (lit) flames += bigFlame(x, cupY - ch - 0.6, small ? 0.8 : 0.95, (1.1 + (i - (8 - night)) * 0.38).toFixed(2), !small);
  });
  candles += `<rect x="${60 - cw / 2}" y="${shY - ch}" width="${cw}" height="${ch + 0.4}" rx="1" fill="url(#hg-wax)" stroke="none"/>${wick(60, shY - ch)}`;
  flames += bigFlame(60, shY - ch - 0.6, small ? 0.9 : 1.12, "0.35", !small);
  const body = `<g stroke-width="${small ? 4.6 : 2.7}">${arms}${stem}</g>${foot}${cups}${knobs}${candles}${flames}`;
  return svg(body, small ? "4 8 112 88" : "0 2 120 94").replace(/hg-gold\)/g, "hg-golds)").replace("<svg ", '<svg class="hx-chanukiah" ');
}

const ART = {
  // a pomegranate with its crown, and a drop of honey
  rosh: () => svg(`<path d="M24 13.5c-7.6 0-12.5 5.4-12.5 11.6 0 6.5 5.3 11.4 12.5 11.4s12.5-4.9 12.5-11.4c0-6.2-4.9-11.6-12.5-11.6z"/>
    <path d="M19.2 14.3 18.4 9l3 2.4L24 7.6l2.6 3.8 3-2.4-.8 5.3"/><path d="M18 24.5c.6-2.6 2.7-4.6 5.4-5" opacity=".7"/>
    <path d="M40.5 23.5c1.6 2 2.2 3.3 2.2 4.4a2.2 2.2 0 0 1-4.4 0c0-1.1.6-2.4 2.2-4.4z" fill="url(#hg-gold)" stroke="none"/>`),
  // the lulav (palm branch with myrtle and willow) and the etrog
  sukkot: () => svg(`<path d="M29 37V4"/><path d="M29 9l-3.2-3.2M29 9l3.2-3.2M29 15l-4-3.6M29 15l4-3.6M29 21l-4.4-3.8M29 21l4.4-3.8"/>
    <path d="M29 27c-3-1-4.7-3.4-5.3-6.2M29 27c3-1 4.7-3.4 5.3-6.2" opacity=".75"/>
    <path d="M10.5 28.5c0-4.2 3.7-7.3 8-7.3 3.6 0 6 2.4 6 5.6 0 4.4-4 7.7-8.4 7.7-3.4 0-5.6-2.5-5.6-6z"/><path d="M24.2 24.4l1.8-1.6"/>`),
  // eight candles and the shamash
  chanukah: (night) => bigMenorah(night, true),
  // an almond tree in blossom
  tubishvat: () => svg(`<path d="M24 37V22M24 28l-5-4.5M24 25.5l4.5-4"/>
    <path d="M14.5 21.5a6 6 0 0 1 2.2-11.4 7.6 7.6 0 0 1 14.6 0 6 6 0 0 1 2.2 11.4c-2.3 1.4-5.2 1.6-7.7.6-1.1.5-2.4.5-3.6 0-2.5 1-5.4.8-7.7-.6z"/>
    <circle cx="19" cy="15.5" r="1.3" fill="url(#hg-gold)" stroke="none"/><circle cx="27.5" cy="12.5" r="1.3" fill="url(#hg-gold)" stroke="none"/><circle cx="30" cy="18.5" r="1.3" fill="url(#hg-gold)" stroke="none"/><circle cx="23.5" cy="19" r="1" fill="url(#hg-gold)" stroke="none"/>
    <path d="M17 37h14"/>`),
  // a masquerade mask on a stick
  purim: () => svg(`<path d="M7 17.5c4-2.8 11-2.6 17 .6 6-3.2 13-3.4 17-.6 0 6.8-3.6 11.5-9 11.5-3.6 0-6.3-2.2-8-4.6-1.7 2.4-4.4 4.6-8 4.6-5.4 0-9-4.7-9-11.5z"/>
    <path d="M12 20.5c1.4-1.3 4-1.5 6 .2-1.4 2-4.6 2.2-6-.2zM36 20.5c-1.4-1.3-4-1.5-6 .2 1.4 2 4.6 2.2 6-.2z" fill="url(#hg-gold)" stroke="none"/>
    <path d="M41 23.5l3.5 13" /><path d="M20 12.5c1.2-2.4 2.6-3.6 4-3.6s2.8 1.2 4 3.6" opacity=".7"/>`),
  // a kiddush cup and matzah
  pesach: () => svg(`<path d="M5.5 15.5l17-3 3 18.5-17 3z"/><path d="M10 18.5l9.6-1.7M10.8 23.2l9.6-1.7M11.6 27.9l9.6-1.7" stroke-dasharray=".1 2.6" stroke-width="1.9"/>
    <path d="M30 9h12c0 6.2-2.4 10.6-6 11.6V31M31.5 34h9"/><path d="M31 13.5h10" opacity=".6"/>`),
  // a bonfire
  lagbaomer: () => svg(`<path d="M11 35l26-7.5M37 35l-26-7.5"/>
    <path class="hg-fire" d="M24 30c-5.2 0-8-3.4-8-7.2 0-4.8 4.4-7 4.8-12.3 3 2 4.4 4.4 4.6 7 1.2-1.2 1.8-2.8 1.8-4.8 3.4 2.6 4.8 6.2 4.8 10.1 0 4-2.8 7.2-8 7.2z" fill="url(#hg-flame)" stroke="none"/>`),
  // sheaves of wheat
  shavuot: () => svg(`<path d="M24 37V8M17.5 37c0-8 1.6-15 6.5-21M30.5 37c0-8-1.6-15-6.5-21"/><path d="M19.5 28.5h9"/>
    ${[9, 13.5, 18].map((y) => `<path d="M24 ${y}c-2.6-.6-4-2.2-4-4.4 2.6.2 4 1.8 4 4.4zM24 ${y}c2.6-.6 4-2.2 4-4.4-2.6.2-4 1.8-4 4.4z" fill="url(#hg-gold)" stroke="none"/>`).join("")}
    <path d="M24 5.5V3" />`),
};

const HOLIDAYS = {
  rosh: { name: "Rosh Hashanah", greet: "Shanah Tovah", he: "שנה טובה ומתוקה", text: "Wishing everyone on GalaxySMP a sweet and happy new year." },
  sukkot: { name: "Sukkot", greet: "Chag Sukkot Sameach", he: "חג סוכות שמח", text: "Wishing everyone a joyful Sukkot." },
  chanukah: { name: "Chanukah", greet: "Happy Chanukah", he: "חנוכה שמח", text: (n) => NIGHTS[n - 1] || `Tonight we light the ${ordinal(n)} candle.` },
  tubishvat: { name: "Tu BiShvat", greet: "Happy Tu BiShvat", he: "ט״ו בשבט שמח", text: "Happy new year to the trees. A great day to plant something in your build." },
  purim: { name: "Purim", greet: "Purim Sameach", he: "פורים שמח", text: "Wishing everyone a fun and happy Purim." },
  pesach: { name: "Pesach", greet: "Chag Pesach Sameach", he: "חג כשר ושמח", text: "Wishing everyone a happy and kosher Pesach." },
  lagbaomer: { name: "Lag BaOmer", greet: "Happy Lag BaOmer", he: "ל״ג בעומר שמח", text: "Wishing everyone a happy Lag BaOmer." },
  shavuot: { name: "Shavuot", greet: "Chag Shavuot Sameach", he: "חג שבועות שמח", text: "Wishing everyone a happy Shavuot." },
};

const NIGHTS = [
  "Tonight we light the first candle, and the shamash that lights the rest. Happy Chanukah, everyone!",
  "Two candles tonight. A little brighter every evening.",
  "Three candles are glowing. Wishing everyone a bright Festival of Lights.",
  "Four candles tonight, and we're halfway there. Chag Urim Sameach!",
  "Five candles shining. Keep spreading the light.",
  "Six candles lit. Almost at the grand finale!",
  "Seven candles tonight. One more night to go.",
  "All eight candles are lit! Wishing everyone a warm, joyful end to Chanukah.",
];
const ordinal = (n) => ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"][n] || `${n}th`;

const fmt = (() => { try { return new Intl.DateTimeFormat("en-u-ca-hebrew", { day: "numeric", month: "long" }); } catch { return null; } })();
function hebrew(d) {
  const parts = fmt.formatToParts(d);
  return { day: Number(parts.find((p) => p.type === "day")?.value), month: parts.find((p) => p.type === "month")?.value || "" };
}
const is = (h, month, from, to = from) => h.month === month && h.day >= from && h.day <= to;

// Which holiday it is today (the day before counts too: Jewish holidays start the evening before).
export function todaysHoliday(now = new Date()) {
  const q = new URLSearchParams(location.search);
  if (q.get("holiday") && HOLIDAYS[q.get("holiday")]) return { id: q.get("holiday"), night: Math.max(1, Math.min(8, Number(q.get("night")) || 3)) };
  if (!fmt) return null;
  const h = hebrew(now);
  if (!h.month) return null;
  if (is(h, "Elul", 29) || is(h, "Tishri", 1, 2)) return { id: "rosh" };
  if (is(h, "Tishri", 14, 23)) return { id: "sukkot" };
  for (let k = 0; k < 8; k++) {  // the first candle is lit on the evening of Kislev 24
    const back = hebrew(new Date(now.getTime() - k * 864e5));
    if (back.month === "Kislev" && back.day === 24) return { id: "chanukah", night: k + 1 };
  }
  if (is(h, "Shevat", 14, 15)) return { id: "tubishvat" };
  if (is(h, "Adar", 13, 15) || is(h, "Adar II", 13, 15)) return { id: "purim" };
  if (is(h, "Nisan", 14, 22)) return { id: "pesach" };
  if (is(h, "Iyar", 17, 18)) return { id: "lagbaomer" };
  if (is(h, "Sivan", 5, 7)) return { id: "shavuot" };
  return null;
}

let uid = 0;  // every copy gets its own gradient ids, so a hidden copy never blanks a visible one
const own = (markup) => { const n = ++uid; return markup.replace(/hg-(golds|gold|flame|glow|wax)/g, `hg-$1-${n}`); };
export function emblemSvg(id, night) { return own(ART[id]?.(night) || ""); }

let done = false;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// Home page, Chanukah: a big lit chanukiah in front of the planet, with a warm glow, floating stars and dreidels, and rising sparks.
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2 21.4 18.6H2.6zM12 21.8 2.6 5.4h18.8z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';
const DREIDEL = '<svg viewBox="0 0 40 58" aria-hidden="true"><rect x="18.4" y="1.5" width="3.2" height="11" rx="1.6" fill="#e9bf63"/><rect x="9" y="11.5" width="22" height="4.5" rx="2" fill="#f2cf7a"/>'
  + '<path d="M9 16h22v21L20 53 9 37z" fill="#2f62d9"/><path d="M20 16h11v21L20 53z" fill="#1d44a8"/><path d="M9 16h4v21l7 16L9 37z" fill="#4a80f0" opacity=".55"/>'
  + '<path d="M20 20.4 25.6 30H14.4zM20 34.4 14.4 24.8h11.2z" fill="none" stroke="#f6dc9a" stroke-width="1.6" stroke-linejoin="round"/><circle cx="20" cy="53.4" r="1.8" fill="#e9bf63"/></svg>';
function chanukahHero(night) {
  const wrap = document.querySelector(".orb-wrap");
  const stage = document.querySelector(".hero-stage");
  if (!wrap || wrap.querySelector(".hx-menorah")) return;
  const art = el("span", "hx-menorah");
  art.innerHTML = own(bigMenorah(night));
  wrap.append(el("span", "hx-halo"), art);
  [["star", "6%", "14%", "30px"], ["star", "86%", "8%", "22px"], ["dreidel", "90%", "58%", "46px"], ["star", "4%", "70%", "20px"], ["dreidel", "12%", "82%", "40px"]].forEach(([kind, x, y, size], i) => {
    const d = el("span", `hx-deco hx-${kind}`);
    d.style.cssText = `--x:${x};--y:${y};--s:${size};--i:${i}`;
    d.innerHTML = kind === "star" ? STAR : DREIDEL;
    wrap.append(d);
  });
  if (stage && !stage.querySelector(".hx-sparks")) {
    const sparks = el("div", "hx-sparks");
    sparks.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 16; i++) {
      const k = el("i");
      k.style.cssText = `--x:${(i * 37 + 11) % 100}%;--d:${((i * 1.3) % 9).toFixed(1)}s;--t:${9 + (i % 5) * 2}s;--z:${2 + (i % 3)}px`;
      sparks.append(k);
    }
    stage.append(sparks);
  }
}

export function decorate() {
  if (done) return;
  const t = todaysHoliday();
  if (!t) return;
  done = true;
  const hol = HOLIDAYS[t.id];
  const chanukah = t.id === "chanukah";
  const label = chanukah ? `${hol.greet}: night ${t.night}` : hol.greet;
  document.documentElement.dataset.holiday = t.id;
  // a round gold medallion next to the logo on every page (with the night number on Chanukah)
  for (const brand of document.querySelectorAll(".site-header .brand, .drawer .brand, .site-drawer .brand")) {
    if (brand.querySelector(".holiday-emblem")) continue;
    const e = el("span", "holiday-emblem");
    e.title = label;
    e.innerHTML = emblemSvg(t.id, t.night);
    if (chanukah) e.append(el("i", "he-night", String(t.night)));
    brand.append(e);
  }
  if (chanukah) chanukahHero(t.night);
  // the festive band at the top of the home page
  const hero = document.querySelector(".hero-stage, .hero-wordmark");
  let dismissed = false;
  try { dismissed = localStorage.getItem("gx_holiday_hide") === `${t.id}-${new Date().getFullYear()}`; } catch { /* ignore */ }
  if (!hero || dismissed || document.querySelector(".holiday-band")) return;
  const band = el("aside", "holiday-band");
  band.dataset.holiday = t.id;
  band.setAttribute("role", "note");
  band.setAttribute("aria-label", label);
  const inner = el("div", "hb-inner");
  const art = el("span", "hb-art");
  art.innerHTML = chanukah ? own(bigMenorah(t.night)) : emblemSvg(t.id, t.night);
  for (let i = 0; i < 5; i++) art.append(el("i", "hb-spark"));
  const words = el("div", "hb-words");
  const top = el("div", "hb-top");
  const he = el("span", "hb-he", hol.he);
  he.lang = "he";
  he.dir = "rtl";
  top.append(el("b", "", hol.greet), he);
  words.append(top, el("p", "", typeof hol.text === "function" ? hol.text(t.night) : hol.text));
  const side = el("div", "hb-side");
  if (chanukah) {
    const dots = el("span", "hb-dots");
    dots.setAttribute("role", "img");
    dots.setAttribute("aria-label", `Night ${t.night} of 8`);
    for (let i = 0; i < 8; i++) dots.append(el("i", i < t.night ? "on" : ""));
    side.append(dots, el("span", "hb-night", `Night ${t.night} of 8`));
  } else {
    side.append(el("span", "hb-chip", hol.name));
  }
  const x = el("button", "hb-close");
  x.type = "button";
  x.setAttribute("aria-label", "Hide greeting");
  x.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  x.addEventListener("click", () => {
    band.classList.add("leaving");
    setTimeout(() => band.remove(), 220);
    try { localStorage.setItem("gx_holiday_hide", `${t.id}-${new Date().getFullYear()}`); } catch { /* ignore */ }
  });
  inner.append(art, words, side, x);
  band.append(inner);
  hero.before(band);
}
