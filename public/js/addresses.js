// Finds addresses of the game ("123 Galaxy Ave, Apt 2") in a text. Used by the chat filter (src/lib/filter.js), by chat
// messages (markdown.js) and by the map. The plugin does the same: find_addresses in endstone_galaxylink/streets.py.
const ENDINGS = { st: "street str", ave: "avenue av", rd: "road", way: "", ct: "court", ln: "lane", dr: "drive", blvd: "boulevard", pl: "place", sq: "square",
  ter: "terrace", cir: "circle", pkwy: "parkway", hwy: "highway", plz: "plaza", aly: "alley", row: "", loop: "", trl: "trail", path: "" };
const ALIAS = new Map(Object.entries(ENDINGS).flatMap(([k, more]) => [k, ...more.split(" ").filter(Boolean)].map((w) => [w, k])));

// "O'Hare-Main" -> ["ohare", "main"] (how names are compared)
export const wordsOf = (text) => String(text).toLowerCase().replace(/['’.]/g, "").match(/[a-z0-9]+/g) || [];
// "123 Galaxy Ave" (as the game writes it) -> "123 galaxy ave"
export const addressKey = (text) => wordsOf(text).join(" ");

const UNIT = /^\s*,?\s*(?:(?:apt|apartment|unit)\b\.?|#)\s*#?([A-Za-z0-9]{1,4})\b/i;

// known: a Set of keys, or a function (key) => true/false. Returns [{ start, end, key, unit }]; the longest match wins.
export function findAddresses(text, known) {
  const has = typeof known === "function" ? known : (k) => known.has(k);
  const toks = [...String(text).matchAll(/[A-Za-z0-9'’.&-]+/g)].map((m) => ({ t: m[0], a: m.index, b: m.index + m[0].length }));
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    if (!/^\d{1,5}$/.test(toks[i].t)) continue;
    let hit = null;
    const soFar = [];
    for (let j = i + 1; j < Math.min(toks.length, i + 10); j++) {
      if (!/^[ \t]+$/.test(text.slice(toks[j - 1].b, toks[j].a))) break;
      soFar.push(...wordsOf(toks[j].t));
      if (!soFar.length) continue;
      const last = soFar[soFar.length - 1];
      const forms = [soFar, ...(ALIAS.has(last) ? [[...soFar.slice(0, -1), ALIAS.get(last)]] : [])];
      for (const f of forms) {
        const key = `${Number(toks[i].t)} ${f.join(" ")}`;
        if (has(key)) hit = { start: toks[i].a, end: toks[j].a + toks[j].t.replace(/[.\-&'’]+$/, "").length, key, j };
      }
    }
    if (!hit) continue;
    const u = UNIT.exec(text.slice(hit.end));
    out.push({ start: hit.start, end: u ? hit.end + u[0].length : hit.end, key: hit.key, unit: u ? u[1].toUpperCase() : "" });
    i = hit.j;
  }
  return out;
}
