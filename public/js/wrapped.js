// Galaxy Wrapped: a story of your time on GalaxySMP, told on cards of moving glass. It plays by itself (tap the right side for next,
// the left side for back, hold to pause), and before the big numbers it asks how well you know yourself. All text goes in with
// textContent. The glass is in wrapped-glass.js, the questions in wrapped-quiz.js, the share picture in wrapped-card.js.
import { iconEl, toast } from "/js/site.js";
import { h, getJson, postJson } from "/js/dialog.js";
import { Music } from "/js/wrapped-music.js";
import { Sfx } from "/js/wrapped-sfx.js";
import { Glass, PALETTES } from "/js/wrapped-glass.js";
import { makeQuiz, pickQuestion, hoursQuestion, quizTitle, fogged } from "/js/wrapped-quiz.js";
import { shareCanvas } from "/js/wrapped-card.js";

const root = document.getElementById("wr-root");
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const usd = (c) => {
  const d = Math.abs(Number(c) / 100);
  for (const [s, u] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (d >= s) return `$${(d / s).toFixed(d / s >= 100 ? 0 : 1).replace(/\.0$/, "")}${u}`;
  return `$${d.toFixed(d % 1 ? 2 : 0)}`;
};
const many = (n, one, more = `${one}s`) => `${fmt(n)} ${Number(n) === 1 ? one : more}`;
const longDay = (s) => new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" });
const monthYear = (s) => new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const hour12 = (n) => `${n % 12 || 12} ${n < 12 ? "AM" : "PM"}`;
const minutesText = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const hoursText = (v) => `${Number(v) % 1 ? Number(v).toFixed(1) : fmt(v)} hour${Number(v) === 1 ? "" : "s"}`;
const topPct = (pct) => (pct >= 100 ? "#1" : `Top ${Math.max(1, 100 - pct)}%`);
const PARTS = {
  morning: ["Mornings", "You started your days on GalaxySMP."], afternoon: ["Afternoons", "After school or work, you logged in."],
  evening: ["Evenings", "Your evenings belonged to GalaxySMP."], night: ["Late nights", "Everyone else was asleep. You were playing."],
};
const TYPES = ["The Deep Miner", "The Architect", "The Warrior", "The Tycoon", "The Social Butterfly", "The Night Owl", "The Adventurer"];
let muted = false;
try { muted = localStorage.getItem("wr-muted") === "1"; } catch { /* private mode */ }
// People who asked their device for less motion get the same story without the moving parts.
const reducedQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const reduced = () => Boolean(reducedQuery?.matches);

// ===================================================================
// Pieces of a card
// ===================================================================
const kicker = (t) => h("p", { class: "gwr-k", text: t });          // the title of a card, in a white oval
// the year in big glossy pieces: a drop, a cushion, a ball and a tile
const yearPieces = (period) => { const y = /\d{4}/.exec(period.title)?.[0] || "2026"; return h("div", { class: "gwr-year", role: "img", "aria-label": y }, ...[...y].map((n, k) => h("span", { class: `p${k}`, "aria-hidden": "true" }, h("b", { text: n }))), ...[0, 1, 2].map((k) => h("i", { class: `s${k}`, "aria-hidden": "true" }))); };
const head = (t, cls = "") => h("h2", { class: `gwr-h ${cls}`, text: t });
const line = (t) => h("p", { class: "gwr-line", text: t });
const facts = (...rows) => { const r = rows.filter(Boolean); return r.length ? h("dl", { class: "gwr-facts" }, ...r.map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: v })))) : null; };

// a big number that counts up. Screen readers get the final number straight away.
function big(to, { format = fmt, unit = "", small = false } = {}) {
  const v = h("span", { class: "v", "aria-hidden": "true", text: format(to) });
  const el = h("p", { class: `gwr-big${small ? " small" : ""}` }, h("span", { class: "gwr-num" }, v, h("span", { class: "gwr-sr", text: format(to) })), unit ? h("span", { class: "gwr-unit", text: unit }) : null);
  el._count = () => {
    if (reduced()) return;
    const start = performance.now() + 260, ms = 1500;
    const step = (t) => {
      const k = Math.max(0, Math.min(1, (t - start) / ms));
      v.textContent = format(k < 1 ? to * (1 - (1 - k) ** 4) : to);
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    v.textContent = format(0);
    el._raf = requestAnimationFrame(step);
  };
  el._stop = () => cancelAnimationFrame(el._raf);
  return el;
}

// rounded bars, the busiest one filled solid
function bars(values, labels, label) {
  const top = Math.max(1e-9, ...values), peak = values.indexOf(Math.max(...values));
  return h("div", { class: "gwr-bars", role: "img", "aria-label": label },
    ...values.map((v, k) => h("div", { class: k === peak ? "peak" : "", style: `--k:${k}` }, h("span", {}, h("i", { style: `height:${Math.max(v > 0 ? 10 : 4, Math.round((v / top) * 100))}%` })), h("small", { text: labels[k] || "" }))));
}

const svg = (tag, attrs) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
// the day as a clock: 24 rays, longer when you played more
function dayClock(hourBars, peak) {
  const s = svg("svg", { viewBox: "-110 -110 220 220", class: "gwr-clock", role: "img", "aria-label": `When you play, hour by hour. Busiest: ${hour12(peak)}.` });
  hourBars.forEach((v, n) => {
    const a = (n / 24) * Math.PI * 2 - Math.PI / 2, r0 = 40, r1 = r0 + 7 + v * 0.42;
    const l = svg("line", { x1: Math.cos(a) * r0, y1: Math.sin(a) * r0, x2: Math.cos(a) * r1, y2: Math.sin(a) * r1, class: n === peak ? "peak" : "" });
    l.style.setProperty("--k", n); s.append(l);
  });
  for (const [t, x, y] of [["12a", 0, -23], ["6a", 24, 4], ["12p", 0, 31], ["6p", -24, 4]]) { const e = svg("text", { x, y }); e.textContent = t; s.append(e); }
  return s;
}

// how high your blocks would reach, as glass filling up next to things you know
function tower(n) {
  const marks = [[330, "Eiffel Tower"], [828, "Burj Khalifa"], [8848, "Mount Everest"], [100000, "The edge of space"]];
  const past = marks.filter(([m]) => n >= m), next = marks.find(([m]) => n < m), shown = [...past.slice(next ? -1 : -2), next].filter(Boolean);
  const top = next ? next[0] : n, at = (m) => Math.sqrt(m / top) * (next ? 92 : 100);
  return h("div", { class: "gwr-tower" }, h("div", { class: "gwr-tube", "aria-hidden": "true" }, h("i", { style: `height:${Math.max(4, at(n)).toFixed(1)}%` })),
    h("ul", {}, ...shown.map(([m, name]) => h("li", { class: n >= m ? "past" : "", style: `bottom:${at(m).toFixed(1)}%` }, h("b", { text: name }), h("small", { text: `${fmt(m)} blocks high` })))));
}

const track = (label, pct) => h("div", { class: "gwr-track" }, h("span", { text: label }), h("b", { text: topPct(pct) }), h("div", { "aria-hidden": "true" }, h("i", { style: `width:${Math.max(6, Math.min(100, pct))}%` })));

// friends as drops: the more hours together, the bigger the drop
function friendDrops(list) {
  const top = Math.max(...list.map((f) => f.hours), 0.1);
  return h("div", { class: "gwr-friends", "aria-hidden": "true" }, ...list.map((f, k) => h("span", { style: `--s:${(0.5 + 0.5 * Math.sqrt(f.hours / top)).toFixed(2)};--k:${k}`, text: String(f.name).replace(/^[^\p{L}\p{N}]+/u, "").slice(0, 1).toUpperCase() || "?" })));
}

const table = (rows, cls = "") => h("ol", { class: `gwr-table ${cls}` }, ...rows.map(({ who, sub, val, me }) => h("li", { class: me ? "me" : "" }, h("span", {}, h("b", { text: who }), sub ? h("small", { text: sub }) : null), h("span", { text: val }))));

// ===================================================================
// The cards. { pal: colours, q: a question asked first (with its own colours, qpal), body: () => what's on the card, ms: how long it stays }
// ===================================================================
function buildSlides(d, period) {
  const me = d.me, sv = d.server, slides = [], year = period.kind === "year";
  const add = (pal, body, o = {}) => slides.push({ pal, body, ms: 7000, ...o });
  const play = me && !me.quiet;

  if (!me) {
    add("cobalt", () => [yearPieces(period), kicker("Wrapped"), h("h1", { class: "gwr-title words", text: year ? `GalaxySMP's ${period.short}` : `GalaxySMP in ${period.range}` }),
      line(d.linked ? "You didn't play in this period, but here's how the server did." : "Link your Minecraft account (type /link in game) to get your own recap. Here's how the server did.")], { intro: true });
  } else {
    add("cherry", () => [yearPieces(period), kicker("Wrapped"), h("h1", { class: "gwr-title", text: me.name }),
      line(year ? `This was your ${period.short} on GalaxySMP.${me.since ? ` You've been here since ${monthYear(me.since)}.` : ""}` : `Here's your ${period.range} on GalaxySMP.`)], { intro: true });
  }
  if (me && me.quiet) {
    add("sky", () => [kicker("A quiet one"), head(me.hours ? `You played ${hoursText(me.hours)}` : "You took a little break"), line("Play more and your next recap will have a lot more in it.")]);
  }
  if (play) {
    add("butter", () => [kicker("Before we start"), head("How well do you know yourself?", "xl"), line("Take a guess before you see each answer. We'll keep score.")], { ms: 5500 });

    // hours
    const movies = me.hours >= 8 ? (me.hours >= 48 ? `That's ${Number((me.hours / 24).toFixed(me.hours / 24 >= 10 ? 0 : 1))} full days without a break.` : `That's about ${Math.round(me.hours / 2)} movies back to back.`) : "Every hour counts.";
    add("cherry", () => [kicker("Time played"), big(me.hours, { unit: "hours", format: (v) => (me.hours < 100 && me.hours % 1 ? v.toFixed(1) : fmt(v)) }), line(movies),
      facts(["Days you played", fmt(me.days)], ["Longest session", me.longestMin ? minutesText(me.longestMin) : "–"],
        me.rank && me.rank <= 10 && me.ranked >= 5 ? ["Most time played", `#${me.rank} on the server`] : me.playPct >= 50 ? ["Compared with everyone", topPct(me.playPct)] : null,
        me.vsPrev?.pct >= 5 ? [year ? "Compared with last year" : "Compared with last time", `+${fmt(me.vsPrev.pct)}%`] : null)], { q: hoursQuestion(me.hours), qpal: "sky" });

    // the busiest month or week
    if (me.buckets?.length >= 3) {
      const vals = me.buckets.map((b) => b.hours), pk = me.buckets[vals.indexOf(Math.max(...vals))];
      const others = me.buckets.filter((b) => b !== pk).sort((a, b) => b.hours - a.hours).slice(0, 5).sort(() => Math.random() - 0.5).map((b) => b.name);
      const cap = (t) => t[0].toUpperCase() + t.slice(1);
      add("mint", () => [kicker(year ? "Your year, month by month" : "Week by week"), head(year ? `${pk.name} was your month` : cap(pk.name)), bars(vals, me.buckets.map((b, k) => (year ? b.label : k % 2 ? "" : b.label)), `Hours played. ${me.buckets.map((b) => `${b.label}: ${b.hours}`).join(", ")}`),
        line(`${hoursText(pk.hours)}, more than any other ${year ? "month" : "week"}.`)],
      { q: pickQuestion("busiest", year ? "Which month did you play the most?" : "Which week did you play the most?", cap(pk.name), others.map(cap)), qpal: "forest" });
    }
    // time of day
    if (me.partOfDay) {
      const [title, text] = PARTS[me.partOfDay], clock = me.hourBars?.length === 24 && me.peakHour != null;
      add("cobalt", () => [kicker("When you play"), head(title), clock ? dayClock(me.hourBars, me.peakHour) : null, line(text),
        facts(clock ? ["Busiest hour", hour12(me.peakHour)] : null, me.favoriteDay ? ["Favorite day", me.favoriteDay] : null)],
      { q: pickQuestion("when", "When do you play the most?", title, Object.values(PARTS).map((p) => p[0])), qpal: "butter" });
    }
    // streak, or the single biggest day
    if (me.streak >= 3) {
      add("ember", () => [kicker("Your longest streak"), big(me.streak, { unit: "days in a row" }), h("div", { class: "gwr-chain", "aria-hidden": "true" }, ...Array.from({ length: Math.min(me.streak, 28) }, (_, k) => h("i", { style: `--k:${k}` }))),
        me.bestDay ? line(`Your biggest day was ${longDay(me.bestDay.day)}, with ${minutesText(me.bestDay.minutes)}.`) : null]);
    } else if (me.bestDay?.minutes >= 180) {
      add("ember", () => [kicker("Your biggest day"), head(longDay(me.bestDay.day), "xl"), line(`You played for ${minutesText(me.bestDay.minutes)} that day.`)]);
    }
    // blocks
    const broke = me.mined, built = me.placed;
    if (broke) add("rose", () => [kicker("Blocks broken"), big(broke), broke >= 200 ? tower(broke) : line("Every block counts."), broke >= 200 ? line("That's how high they'd reach, stacked up.") : null],
      { q: built ? pickQuestion("blocks", "Did you break more blocks, or place more?", broke > built ? "Break more" : "Place more", ["Break more", "Place more"]) : null, qpal: "berry" });
    if (built) add("forest", () => {
      const share = Math.round((built / Math.max(1, built + broke)) * 100);
      return [kicker("Blocks placed"), big(built), broke ? h("div", { class: "gwr-split", role: "img", "aria-label": `${share}% placed, ${100 - share}% broken` }, h("i", { style: `width:${Math.max(8, Math.min(92, share))}%` })) : null,
        broke ? h("div", { class: "gwr-ends" }, h("span", { text: `${share}% placed` }), h("span", { text: `${100 - share}% broken` })) : null,
        line(built > broke ? "You built more than you broke." : "Block by block, you left your mark."), me.placedPct >= 50 ? facts(["Compared with everyone", topPct(me.placedPct)]) : null];
    });
    // battle
    const pv = me.pvp, bw = me.bedwars;
    if (me.kills || me.bwWins || pv || bw) {
      const lead = me.kills ? [me.kills, "mobs defeated"] : me.bwWins ? [me.bwWins, `Bedwars win${me.bwWins === 1 ? "" : "s"}`] : pv?.wins ? [pv.wins, `PvP win${pv.wins === 1 ? "" : "s"}`] : null;
      add("berry", () => [kicker("In battle"), lead ? big(lead[0], { unit: lead[1] }) : head("You joined the fight"),
        facts(me.kills && me.bwWins ? ["Bedwars wins", fmt(me.bwWins)] : null, bw ? ["Bedwars games", fmt(bw.games)] : null, bw?.beds > 0 ? ["Beds destroyed", fmt(bw.beds)] : null, pv ? ["PvP matches", `${fmt(pv.matches)}, ${fmt(pv.wins)} won`] : null, pv?.rating > 0 ? ["PvP rating", `+${pv.rating}`] : null)]);
    }
    // money
    if (me.money > 0 || me.web.jobsDone || me.quests) {
      add("mint", () => [kicker("Money"), me.money > 0 ? big(me.money, { format: (v) => `+${usd(v)}`, unit: "added to your balance" }) : head("You kept busy"),
        facts(me.quests ? ["Quests done", fmt(me.quests)] : null, me.web.jobsDone ? ["Jobs done", `${fmt(me.web.jobsDone)}, for ${usd(me.web.jobsEarned)}`] : null, me.web.trades ? ["Trades", fmt(me.web.trades)] : null)]);
    }
    // compared with everyone
    const cats = [["Playtime", me.playPct, me.hours], ["Mining", me.minedPct, me.mined], ["Building", me.placedPct, me.placed], ["Fighting", me.killsPct, me.kills], ["Earning", me.moneyPct, me.money]]
      .filter(([, pct, has]) => has > 0 && Number.isFinite(pct)).sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (cats.length >= 2 && cats[0][1] >= 50) add("sky", () => [kicker("Compared with everyone"), head(`You're best at ${cats[0][0].toLowerCase()}`), h("div", { class: "gwr-tracks" }, ...cats.map(([n, p]) => track(n, p)))]);
    // friends
    if (me.friends?.length) {
      const [f, ...rest] = me.friends;
      add("butter", () => [kicker("Your closest friend here"), friendDrops(me.friends), head(f.name, "name"), line(`You were online together for ${hoursText(f.hours)}.`),
        facts(...rest.map((r) => [r.name, hoursText(r.hours)]), me.friendCount > 1 ? ["Players you shared the server with", fmt(me.friendCount)] : null)],
      { q: pickQuestion("friend", "Who were you online with the most?", f.name, [...rest.map((r) => r.name), ...(sv.top || []).map((t) => t.name).filter((n) => n !== me.name && !me.friends.some((x) => x.name === n))]), qpal: "cherry" });
    }
    if (me.pets || me.items >= 3) {
      add("rose", () => [kicker("Along the way"), head(me.pets ? `${many(me.pets.total, "new pet")}` : `${fmt(me.items)} new items`),
        me.pets ? h("ul", { class: "gwr-names" }, ...me.pets.names.map((n) => h("li", { text: n }))) : line("Another page filled in your collection book."), me.pets && me.items >= 3 ? line(`And ${fmt(me.items)} new items in your collection book.`) : null]);
    }
    if (me.achievements) {
      const rest = (me.topAch || []).slice(1);
      add("cobalt", () => [kicker("Achievements"), big(me.achievements, { unit: "unlocked" }), me.rarest ? line(`Your rarest is ${me.rarest.name}. Only ${me.rarest.pct}% of players have it.`) : null, facts(...rest.map((a) => [a.name, `${a.pct}% have it`]))]);
    }
    const w = me.web;
    if (w.messages || w.dms || w.builds) {
      add("ember", () => [kicker("In the community"), w.messages + w.dms ? big(w.messages + w.dms, { unit: "messages sent" }) : head(`${many(w.builds, "build")} shared`),
        facts(w.channel ? ["Favorite channel", `#${w.channel}`] : null, w.emoji && w.emoji.length <= 8 ? ["Favorite emoji", w.emoji] : null, w.reactions ? ["Reactions you got", fmt(w.reactions)] : null, w.builds && w.messages + w.dms ? ["Builds shared", fmt(w.builds)] : null)]);
    }
    // the player type: a last guess, then the answer is behind fogged glass
    add("berry", () => [kicker("Your player type"), h("div", { class: "gwr-type" }, h("h2", { class: "gwr-h xl", text: me.type.name }), line(me.type.line)), me.alsoType ? line(`With a bit of ${me.alsoType.name}.`) : null],
      { fog: true, ms: 7500, q: pickQuestion("type", "What kind of player are you?", me.type.name, [me.alsoType?.name, ...TYPES.filter((t) => t !== me.type.name && t !== me.alsoType?.name).sort(() => Math.random() - 0.5)].slice(0, 4)), qpal: "mint" });
    slides.push({ pal: "butter", score: true, ms: 11000 });
  }

  // the whole server
  add("forest", () => [kicker(me ? "And all of us together" : "The whole server"), big(sv.hours, { unit: "hours played" }),
    facts(["Players", fmt(sv.players)], ["Blocks broken", fmt(sv.mined)], ["Blocks placed", fmt(sv.placed)], sv.newPlayers ? ["New players", fmt(sv.newPlayers)] : null, sv.messages ? ["Messages", fmt(sv.messages)] : null, sv.jobsDone ? ["Jobs done", fmt(sv.jobsDone)] : null)], { ms: 8000 });
  const L = sv.leaders || {}, isMe = (n) => Boolean(me && n === me.name);
  const rows = [["Most blocks broken", L.miner, fmt], ["Most blocks placed", L.builder, fmt], ["Most mobs defeated", L.fighter, fmt], ["Biggest earner", L.earner, (v) => `+${usd(v)}`], ["Most Bedwars wins", L.winner, fmt]].filter(([, who]) => who);
  if (rows.length >= 3) add("sky", () => [kicker("Server leaders"), head("Who did the most"), table(rows.map(([sub, who, f]) => ({ who: who.name, sub: isMe(who.name) ? `${sub}. That's you!` : sub, val: f(who.value), me: isMe(who.name) })))], { ms: 9000 });
  if (sv.top?.length) add("cherry", () => [kicker("Most time played"), head("Top players"), table(sv.top.map((t) => ({ who: t.name, val: `${t.hours}h`, me: isMe(t.name) })), "ranked"),
    sv.busiestDay ? line(`Busiest day: ${longDay(sv.busiestDay.day)}, with ${sv.busiestDay.peak} players on at once.`) : null], { ms: 9000 });
  slides.push({ pal: "cobalt", share: true });
  return slides;
}

// ===================================================================
// The player
// ===================================================================
function play(d, period, onClose) {
  const slides = buildSlides(d, period), questions = slides.filter((s) => s.q).length;
  const still = reduced(), music = new Music({ muted: () => muted }), sfx = new Sfx({ muted: () => muted });
  const answers = new Map();
  let i = -1, timer = null, started = 0, left = 0, paused = false, timing = false, closed = false, picture = null, cur = null;
  const later = new Set();
  const wait = (fn, ms) => { const id = setTimeout(() => { later.delete(id); fn(); }, ms); later.add(id); };

  const segs = h("div", { class: "gwr-segs", "aria-hidden": "true" }, ...slides.map(() => h("span", {}, h("i"))));
  const stage = h("div", { class: "gwr-stage" }), cv = h("canvas", { class: "gwr-glass", "aria-hidden": "true" });
  const soundBtn = h("button", { class: "gwr-ctl", type: "button" }), closeBtn = h("button", { class: "gwr-ctl round", type: "button", "aria-label": "Close" }, iconEl("close"));
  const drawSound = () => { soundBtn.textContent = muted ? "Sound off" : "Sound on"; soundBtn.setAttribute("aria-pressed", String(!muted)); };
  drawSound();
  const prevTap = h("button", { class: "gwr-tap prev", type: "button", "aria-label": "Previous" }), nextTap = h("button", { class: "gwr-tap next", type: "button", "aria-label": "Next" });
  const ov = h("div", { class: "gwr-overlay", role: "dialog", "aria-modal": "true", "aria-label": period.title, tabindex: "-1" }, cv, prevTap, nextTap, stage,
    h("div", { class: "gwr-top" }, segs, h("div", { class: "gwr-ctls" }, h("span", { text: period.title }), soundBtn, closeBtn)));
  document.body.append(ov);
  document.body.classList.add("gwr-open");
  const glass = new Glass(cv, { still });
  ov.classList.toggle("flat", !glass.ok);
  ov.focus({ preventScroll: true });

  // ----- the card: text sits in the page, the glass behind it follows its size -----
  function fit(now = false) {
    const el = cur?.el;
    if (!el || !el.isConnected) return;
    el.style.zoom = "";
    for (const t of el.querySelectorAll(".gwr-title, .gwr-h, .gwr-big .gwr-num")) {       // long names and numbers get smaller until they fit
      t.style.fontSize = "";
      let size = parseFloat(getComputedStyle(t).fontSize);
      for (let n = 0; n < 14 && t.scrollWidth > t.clientWidth + 1; n++) { size *= 0.93; t.style.fontSize = `${size.toFixed(1)}px`; }
    }
    const cs = getComputedStyle(stage), room = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (el.offsetHeight > room) el.style.zoom = Math.max(0.4, room / el.offsetHeight - 0.005).toFixed(3);
    const s = stage.getBoundingClientRect(), k = Number(el.style.zoom) || 1, w = el.offsetWidth * (el.currentCSSZoom ? k : 1), ht = el.offsetHeight * (el.currentCSSZoom ? k : 1);
    // measured without the moving-in animation: the card is always in the middle of the stage
    const midY = s.top + parseFloat(cs.paddingTop) + room / 2;
    const r = el.getBoundingClientRect(), rw = still ? r.width : w, rh = still ? r.height : ht;
    glass.shape({ left: s.left + (s.width - rw) / 2, top: midY - rh / 2, width: rw, height: rh }, now);
  }
  function fill(pal, children, dir, rays = false) {
    const old = cur?.el;
    const ink = PALETTES[pal][4];
    ov.dataset.ink = ink === "#ffffff" ? "light" : "dark";
    ov.style.setProperty("--ink", ink); ov.style.setProperty("--tint", PALETTES[pal][3]); ov.style.setProperty("--field", PALETTES[pal][0]); ov.style.setProperty("--field2", PALETTES[pal][1]);
    const el = h("div", { class: "gwr-card", style: `--dir:${dir}` }, ...children.filter(Boolean));
    el.style.color = ink;                                     // the old card keeps its own ink while it leaves
    [...el.children].forEach((c, n) => c.style.setProperty("--i", String(n)));
    if (old) {
      old.querySelectorAll(".gwr-big").forEach((b) => b._stop?.());
      if (still) old.remove(); else { old.style.setProperty("--dir", dir); old.classList.add("out"); old.inert = true; setTimeout(() => old.remove(), 260); }
    }
    cur = { ...cur, el };
    stage.append(el);
    glass.colors(pal, rays); fit(!old); if (old) glass.nudge(dir);
    el.querySelectorAll(".gwr-big").forEach((b) => b._count?.());
    return el;
  }

  // ----- time -----
  const seg = () => segs.children[i].firstChild;
  const setSegs = () => [...segs.children].forEach((b, k) => { b.firstChild.style.transition = "none"; b.firstChild.style.width = k < i ? "100%" : "0%"; b.classList.toggle("on", k === i); });
  const run = (ms) => {
    left = ms; started = Date.now(); timing = true;
    void seg().offsetWidth; seg().style.transition = `width ${ms}ms linear`; seg().style.width = "100%";
    timer = setTimeout(() => show(i + 1), ms);
  };
  function pause() {
    if (paused || !timing) return;
    paused = true; ov.classList.add("paused"); clearTimeout(timer);
    const w = getComputedStyle(seg()).width; seg().style.transition = "none"; seg().style.width = w; left -= Date.now() - started;
  }
  function resume() { if (!paused) return; paused = false; ov.classList.remove("paused"); run(Math.max(300, left)); }

  // ----- the slides -----
  function answer(s, dir = 1) {                               // the card with the facts (after the question, if there was one)
    cur.asking = false;
    const got = s.q && answers.get(s.q.id), kids = s.body().filter(Boolean);
    if (got) kids.splice(1, 0, h("p", { class: `gwr-you${got.ok ? " ok" : ""}` }, got.ok ? iconEl("check") : null, `You said ${got.you.replace(/^The /, "the ")}`));
    if (s.fog && !s.cleared) {
      const at = kids.findIndex((k) => k.classList.contains("gwr-type")), extra = kids.splice(at + 1);
      const f = fogged(kids[at], { sfx, tint: PALETTES[s.pal][3], onClear: () => { s.cleared = true; cur.fog = null; extra.forEach((x) => { x.style.setProperty("--i", "0"); el.append(x); }); hint.remove(); fit(); glass.nudge(1, 1.2); run(s.ms); } });
      const hint = line("Wipe the glass to see it.");
      kids[at] = f.box; kids.push(hint, f.btn);
      const el = fill(s.pal, kids, dir);
      cur.fog = f; f.paint();
      return;
    }
    fill(s.pal, kids, dir); run(s.ms);
  }
  function ask(s, dir) {
    cur.asking = true;
    const n = slides.filter((x) => x.q).indexOf(s) + 1;
    fill(s.qpal, [h("h2", { class: "gwr-k ask", text: s.q.ask }), h("p", { class: "gwr-count", text: `Question ${n} of ${questions}` }), ...makeQuiz(s.q, { sfx, done: (r) => { answers.set(r.id, r); picture = null; cur.asking = false; cur.settled = true; glass.nudge(1, 0.7); wait(() => answer(s), 1500); } })], dir);
  }
  function scoreBody() {
    const list = [...answers.values()], right = list.filter((r) => r.ok).length;
    if (!list.length) return [kicker("How well do you know yourself?"), head("You kept your guesses to yourself"), line("Watch again and answer the questions to get a score.")];
    const short = { hours: "Hours played", busiest: period.kind === "year" ? "Busiest month" : "Busiest week", when: "Time of day", blocks: "Break or place", friend: "Closest friend", type: "Player type" };
    return [kicker("How well do you know yourself?"), head(quizTitle(right, list.length)), h("p", { class: "gwr-big small" }, h("span", { class: "gwr-num", text: `${right} of ${list.length}` }), h("span", { class: "gwr-unit", text: "right" })),
      h("ul", { class: "gwr-score" }, ...list.map((r) => h("li", { class: r.ok ? "ok" : "" }, h("span", { class: "m" }, iconEl(r.ok ? "check" : "close"), h("span", { class: "gwr-sr", text: r.ok ? "Right" : "Wrong" })), h("span", {}, h("small", { text: short[r.id] }), h("b", { text: typeof r.answer === "number" ? hoursText(r.answer) : r.answer })), r.ok ? null : h("em", { text: `You said ${r.you.replace(/^The /, "the ")}` }))))];
  }
  function show(k, dir = k >= i ? 1 : -1) {
    if (closed) return;
    const next = Math.max(0, Math.min(slides.length - 1, k));
    if (next === i) return;
    clearTimeout(timer); for (const id of later) clearTimeout(id); later.clear();
    timing = false; paused = false; ov.classList.remove("paused");
    i = next;
    const s = slides[i];
    cur = { el: cur?.el, s };
    setSegs();
    prevTap.disabled = i === 0;
    if (s.share) fill(s.pal, shareBody(), dir, true);
    else if (s.score) { fill(s.pal, scoreBody(), dir, true); run(s.ms); }
    else if (s.intro) {
      fill(s.pal, [...s.body(), h("button", { class: "gwr-btn", type: "button", text: "Let's go", onclick: () => { music.start(); sfx.unlock(); sfx.drop(); show(1); } })], dir, true); cur.el.classList.add("intro"); fit(true);
    } else if (s.q && !answers.has(s.q.id)) ask(s, dir);
    else answer(s, dir);
  }
  // "next": an open question or fogged glass shows its answer first
  function forward() {
    if (cur.settled || cur.asking) { for (const id of later) clearTimeout(id); later.clear(); cur.settled = false; sfx.drop(); answer(cur.s); } else if (cur.fog) cur.fog.clear();
    else { if (i < slides.length - 1) sfx.drop(); show(i + 1); }
  }
  function back() { if (i > 0) sfx.drop(false); show(i - 1); }

  // ----- the end: a picture to share -----
  function getPicture() {
    if (picture) return picture;
    const me = d.me, list = [...answers.values()], sv = d.server;
    const canvas = shareCanvas(me && !me.quiet ? {
      name: me.name, period: period.short, big: { value: me.hours >= 100 ? fmt(me.hours) : String(me.hours), unit: "hours played" }, type: me.type.name.replace(/^The /, ""), quiz: list.length ? `${list.filter((r) => r.ok).length}/${list.length}` : null,
      rows: [["Days played", fmt(me.days)], me.mined ? ["Blocks broken", fmt(me.mined)] : null, me.placed ? ["Blocks placed", fmt(me.placed)] : null, me.friends?.[0] ? ["Closest friend", me.friends[0].name] : null].filter(Boolean),
    } : { name: "GalaxySMP", period: period.short, big: { value: fmt(sv.hours), unit: "hours played by everyone" }, rows: [["Players", fmt(sv.players)], ["Blocks broken", fmt(sv.mined)], ["Blocks placed", fmt(sv.placed)]] });
    picture = { canvas, url: canvas.toDataURL("image/jpeg", 0.9) };
    return picture;
  }
  function shareBody() {
    const { canvas, url } = getPicture();
    const img = h("img", { class: "gwr-pic", src: url, alt: "Your recap picture", width: "1080", height: "1920", draggable: "false" });
    const save = h("button", { class: "gwr-btn", type: "button", onclick: () => canvas.toBlob(async (blob) => {
      const file = new File([blob], `galaxy-wrapped-${period.key}.png`, { type: "image/png" });
      try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: period.title }); return; } } catch (err) { if (err?.name === "AbortError") return; }
      const url2 = URL.createObjectURL(blob), a = h("a", { href: url2, download: file.name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url2), 10000);
      toast("Picture saved.");
    }, "image/png") }, "Share picture");
    const post = h("button", { class: "gwr-btn ghost", type: "button", onclick: async () => {
      post.disabled = true;
      try { toast((await postJson(`/api/wrapped/${period.key}/share`, {})).message); } catch (err) { post.disabled = false; toast(err.message); }
    } }, "Post on #Timeline");
    const again = h("button", { class: "gwr-btn ghost", type: "button", onclick: () => { answers.clear(); picture = null; slides.forEach((s) => { s.cleared = false; }); sfx.reveal(); show(0, -1); } }, "Watch again");
    return [kicker("That's a wrap"), img, h("div", { class: "gwr-actions" }, save, d.me && !d.me.quiet && !period.preview ? post : null, again)];
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer); for (const id of later) clearTimeout(id);
    cur?.el?.querySelectorAll(".gwr-big").forEach((b) => b._stop?.());
    music.stop(); sfx.stop();
    document.body.classList.remove("gwr-open");
    document.removeEventListener("keydown", onKey); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("resize", onResize);
    ov.classList.add("closing"); setTimeout(() => { glass.stop(); ov.remove(); }, still ? 0 : 280);
    onClose?.();
  }
  const onKey = (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (e.key === "Escape") close();
    else if (e.key === "Tab") {                               // keep the focus inside the story
      const all = [...ov.querySelectorAll("button:not(:disabled), input:not(:disabled)")].filter((x) => !x.closest("[inert]")), first = all[0], last = all[all.length - 1];
      if (e.shiftKey && (t === first || t === ov)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && t === last) { e.preventDefault(); first.focus(); }
    } else if (t?.matches("input") || ((e.key === " " || e.key === "Enter") && t?.closest("button, a"))) return;   // let the control do its own thing
    else if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); if (i === 0) { music.start(); sfx.unlock(); } forward(); } else if (e.key === "ArrowLeft") back();
  };
  const onVisible = () => { if (document.hidden) { pause(); glass.pause(); } else { resume(); glass.play(); } };
  const onResize = () => { glass.resize(); fit(true); cur?.fog?.paint(); };
  document.addEventListener("keydown", onKey); document.addEventListener("visibilitychange", onVisible); window.addEventListener("resize", onResize);
  document.fonts?.ready.then(() => { if (!closed) fit(); });
  ov.addEventListener("pointermove", (e) => glass.point((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1));
  closeBtn.addEventListener("click", close);
  soundBtn.addEventListener("click", () => {
    muted = !muted; drawSound();
    try { localStorage.setItem("wr-muted", muted ? "1" : "0"); } catch { /* private mode */ }
    if (!muted) music.start();
    music.setMuted(muted);
  });
  // tap left or right; holding pauses (like stories). A click without a pointer (a keyboard, a screen reader) moves on too.
  for (const [el, go] of [[prevTap, back], [nextTap, forward]]) {
    let down = 0, held = false, hold = null;
    el.addEventListener("pointerdown", () => { down = Date.now(); held = false; clearTimeout(hold); hold = setTimeout(() => { if (down) { held = true; pause(); } }, 240); });
    const up = () => { down = 0; clearTimeout(hold); if (held) resume(); };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("pointerleave", () => { if (down) up(); });
    el.addEventListener("click", () => { if (held) { held = false; return; } if (i === 0) music.start(); sfx.unlock(); go(); });
  }
  show(0); glass.play();
}

// ===================================================================
// The page: the newest recap, older ones, and the owner's preview
// ===================================================================
let heroGlass = null;
async function open(key, button) {
  if (button) button.disabled = true;
  try {
    const d = await getJson(`/api/wrapped/${key}`);
    try { await Promise.race([document.fonts.load('700 48px "Unbounded Variable"'), new Promise((r) => setTimeout(r, 1200))]); } catch { /* another font is used */ }
    heroGlass?.pause();
    play(d, d.period, () => { heroGlass?.play(); button?.focus({ preventScroll: true }); });
  } catch (e) { toast(e.message); }
  if (button) button.disabled = false;
}

async function load() {
  let d;
  try { d = await getJson("/api/wrapped"); } catch {
    root.replaceChildren(h("section", { class: "panel" }, h("p", { class: "text-2", style: "margin:0" }, "Sign in to see your Galaxy Wrapped. ", h("a", { href: "/community", text: "Sign in" }))));
    return;
  }
  const featured = d.periods.find((p) => p.key === d.featured);
  const cv = h("canvas", { class: "gwr-glass", "aria-hidden": "true" });
  const box = h("div", { class: "gwr-hero-card" },
    h("h1", { text: featured ? (featured.kind === "year" ? `Your ${featured.short} is here` : `Your ${featured.short} recap is here`) : "Your time on GalaxySMP, wrapped up" }),
    h("p", { text: featured ? "How well do you know yourself? Guess your own numbers, then see how you really played." : "Every two months you get a recap of what you did on GalaxySMP, and every December a big one for the whole year." }),
    featured ? h("button", { class: "gwr-btn", type: "button", text: "Play my recap", onclick: (e) => open(featured.key, e.currentTarget) })
      : d.next ? h("p", { class: "gwr-next", text: `Next: ${d.next.title}, out ${longDay(d.next.release)}` }) : null);
  const hero = h("section", { class: "gwr-hero" }, cv, yearPieces({ title: featured?.title || d.next?.title || "" }), box);
  const row = (p) => h("button", { class: "gwr-row", type: "button", onclick: (e) => open(p.key, e.currentTarget) }, h("i", { "aria-hidden": "true", style: `--a:${PALETTES[p.kind === "year" ? "cherry" : ["sky", "mint", "butter", "rose", "ember", "cobalt"][Math.floor((Number(p.key.slice(5)) || 1) / 2)]][0]};--b:${PALETTES[p.kind === "year" ? "cherry" : ["sky", "mint", "butter", "rose", "ember", "cobalt"][Math.floor((Number(p.key.slice(5)) || 1) / 2)]][1]}` }), h("span", {}, h("b", { text: p.title }), h("small", { text: p.range })));
  const others = d.periods.filter((p) => p.key !== d.featured);
  const past = others.length ? h("section", { class: "panel gwr-panel" }, h("h2", { text: "Past recaps" }), h("div", { class: "gwr-list" }, ...others.map(row))) : null;
  const preview = d.canPreview ? h("section", { class: "panel gwr-panel" }, h("h2", { text: "Owner preview" }),
    h("p", { class: "text-3 small", text: "Watch the recap for the period that's still going, with the numbers so far. Only you can see this. Players get theirs when it comes out." }),
    h("div", { class: "gwr-previews" }, h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Preview this 2-month recap", onclick: (e) => open("preview", e.currentTarget) }),
      h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Preview this year's Wrapped", onclick: (e) => open("preview-year", e.currentTarget) }))) : null;
  const when = h("section", { class: "panel gwr-panel" }, h("h2", { text: "When do recaps come out?" }),
    h("ul", {}, h("li", { text: "Every two months, on the 1st: Jan+Feb on March 1, Mar+Apr on May 1, May+Jun on July 1, Jul+Aug on September 1, Sep+Oct on November 1, Nov+Dec on January 1." }),
      h("li", { text: "The big yearly Wrapped comes out on December 1." }), h("li", { text: "You get a notification when yours is ready." })));
  root.replaceChildren(...[hero, past, preview, when].filter(Boolean));

  heroGlass = new Glass(cv, { still: reduced(), set: "hero" });
  hero.classList.toggle("flat", !heroGlass.ok);
  heroGlass.colors("cherry", true);
  const place = () => { const a = hero.getBoundingClientRect(), b = box.getBoundingClientRect(); heroGlass.resize(); heroGlass.shape({ left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height }, true); };
  place();
  if ("ResizeObserver" in window) new ResizeObserver(place).observe(hero); else window.addEventListener("resize", place);
  // the glass only moves while you can see it
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { if (e.isIntersecting && !document.body.classList.contains("gwr-open")) heroGlass.play(); else heroGlass.pause(); }).observe(hero); else heroGlass.play();
  if (new URLSearchParams(location.search).get("play") && featured) open(featured.key);
}

load();
