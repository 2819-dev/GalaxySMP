// The private server report: what the console's helper says, made short and safe to keep in the database (server_report, one
// row), so Claude can check on the server without the owner pasting output. It only reads. Chat, player addresses, secrets
// and sign-in codes never get in: from the log it keeps starts, stops, warnings and errors, and masks what's left.
const LEVEL = /^\[[\d\-/:., T]+\s+(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|CRITICAL|FATAL)\]\s*/i;
const LIFE = /^(Started|Starting|Stopped|Stopping|Failed|galaxysmp\.service)\b|Server started\.|Stopping server|Version:|(Enabling|Disabling|Loading|Loaded|enabled|disabled)\b.*\bv?\d+\.\d+/i;
const SHOW_LINES = new Set(["check", "db_save", "db_restore", "db_fix", "plugin", "addon", "start", "stop", "restart"]);   // the others can print passwords or codes

export function mask(text) {
  return String(text ?? "")
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, "[email]")
    .replace(/((?:secret|token|password|passwd|authorization|bearer|api[_-]?key|code)["']?\s*[:=]?\s*(?:bearer\s+)?)["']?[^\s"',;]{4,}/gi, "$1[hidden]")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "[address]")
    .replace(/(?<![\w:])(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?(?![\w:])/gi, (a) => (/\d/.test(a) ? "[address]" : a))
    .replace(/(?<![\w:])(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}(?![\w:])/gi, "[address]")
    .replace(/\b\d{15,20}\b/g, "[id]")
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{28,}\b/gi, "[hidden]")
    .slice(0, 300);
}

export function logSummary(lines) {
  const out = [];
  let inError = 0, errors = 0, warnings = 0, start = 0;
  for (const [, at, text] of lines || []) {
    const m = LEVEL.exec(text), level = (m?.[1] || "").toUpperCase(), rest = m ? text.slice(m[0].length) : text;
    const life = LIFE.test(rest) && !/<[^>]+>/.test(rest);
    if (/^Started galaxysmp\.service/.test(rest)) { errors = warnings = 0; start = at; }
    if (/^:?\s*Contents of /.test(rest)) continue;          // the whole settings file
    const bad = /^(ERROR|CRITICAL|FATAL)$/.test(level) || (!m && /^Traceback/.test(text)), warn = level.startsWith("WARN");
    if (bad) { errors += 1; inError = 40; } else if (warn) { warnings += 1; inError = 0; } else if (m || life) inError = 0;
    else if (inError) inError -= 1;                     // the rest of an error (a traceback) has no level of its own
    if (bad || warn || life || (!m && inError)) out.push({ at, level: level || (inError ? "ERROR" : "INFO"), text: mask(rest) });
  }
  return { lastStart: start || null, errorsSinceStart: errors, warningsSinceStart: warnings, lines: out.slice(-200) };
}

export function buildReport(link, snap) {
  if (!snap) return { online: false, linked: Boolean(link.linked), lastSeen: link.lastSeen };
  const s = snap.status || {};
  return {
    online: true, linked: true, helper: s.version, game: s.game, xbox: { ...s.xbox, query: s.xboxQuery ?? null }, machine: s.machine, endstone: s.endstone?.replace(/\.dist$/, ""), oldFilesSite: s.oldFiles,
    plugins: (s.plugins || []).map((p) => ({ name: p.name, at: p.at })), packs: s.packs || null, worldCopies: s.worldCopies || null,
    economyCopies: { count: (s.copies || []).length, newest: s.copies?.[0] || null, failedChecks: s.badCopies ?? null },
    log: logSummary(snap.lines),
    jobs: (snap.jobs || []).map((j) => ({ kind: j.kind, title: mask(j.title), state: j.state, at: j.at, note: mask(j.note), lines: SHOW_LINES.has(j.kind) ? (j.lines || []).slice(-40).map(mask) : [] })),
  };
}
