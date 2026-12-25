// The server console (galaxymc.us/console, owner only). The live log and status arrive over a WebSocket from the helper on
// the game server's machine; every button is a normal request, checked by the website and again by the helper.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { toast, copyText } from "/js/site.js";

const LATEST_HELPER = 1;                 // VERSION in /console-agent/agent.py
const KEEP = 2000;
const root = document.getElementById("console-root");
const nice = (t) => new Date(t).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const size = (n) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n >= 2 ** 20 ? `${Math.round(n / 2 ** 20)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const para = (text) => h("p", { class: "text-2", style: "margin:0", text });
const btn = (text, onclick, kind = "secondary", small = true) => h("button", { class: `btn btn-${kind}${small ? " btn-sm" : ""}`, type: "button", text, onclick });
const ofTotal = (a, b) => `${(a / 2 ** 30).toFixed(1)} of ${Math.round(b / 2 ** 30)} GB`;
function howLong(s) {
  const d = Math.floor(s / 86400), hr = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  return d ? `${d} d ${hr} h` : hr ? `${hr} h ${m} min` : m ? `${m} min` : `${s} s`;
}

let link = null, status = null, lines = [], jobs = {}, seen = new Set(), tab = "console", built = false;
const ui = {};

// ---------- asking the server ----------
async function act(action, args = {}) {
  const r = await postJson("/api/console/action", { action, args });
  if (r.job) { seen.delete(r.job); window.scrollTo({ top: 0, behavior: "smooth" }); }
  return r;
}
const tryAct = (action, args) => act(action, args).catch((e) => toast(e.message));
const confirmAct = (title, text, label, action, args, kind = "danger") => openDialog({
  title, body: para(text), actions: [{ label: "Cancel" }, { label, kind, onClick: async () => { await act(action, args); } }] });

function powerDialog(what) {
  const warn = h("select", { class: "input", id: "cn-warn" }, h("option", { value: "60", text: "Tell players, then wait 1 minute" }),
    h("option", { value: "300", text: "Tell players, then wait 5 minutes" }), h("option", { value: "0", text: "Right now" }));
  const stop = what === "stop";
  openDialog({
    title: stop ? "Stop the server?" : "Restart the server?",
    body: h("div", {}, para(stop ? "Everyone is moved out and nobody can join until you press Start. The world is saved first." : "Everyone is moved out for about a minute while it restarts. The world is saved first."),
      h("div", { style: "margin-top:12px" }, field("When", warn))),
    actions: [{ label: "Cancel" }, { label: stop ? "Stop" : "Restart", kind: stop ? "danger" : "primary", onClick: async () => { await act(what, { warn: Number(warn.value) }); } }],
  });
}

async function uploadAndRun(input, action, pattern, wrong) {
  const f = input.files[0];
  input.value = "";
  if (!f) return;
  if (!pattern.test(f.name)) { toast(wrong); return; }
  openDialog({
    title: "Install this file?",
    body: para(`${f.name} (${size(f.size)}). The server restarts to load it, so everyone is moved out for about a minute.`),
    actions: [{ label: "Cancel" }, { label: "Install and restart", kind: "primary", onClick: async () => {
      const res = await fetch("/api/console/upload", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" }, body: f });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "The upload didn't work. Try again.");
      await act(action, { file: d.file, name: f.name });
    } }],
  });
}

// ---------- the log ----------
// Endstone starts its lines with "[date time LEVEL]": we show our own time and use the level for the color.
function parse([, at, text]) {
  const m = /^\[[\d\-/:., T]+\s+(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|CRITICAL|FATAL)\]\s*/i.exec(text);
  const level = (m?.[1] || "").toUpperCase();
  const kind = /ERROR|CRITICAL|FATAL/.test(level) || (!m && /^(Traceback|\w*Error:)/.test(text)) ? "error" : level.startsWith("WARN") ? "warn" : "";
  return { at, text: m ? text.slice(m[0].length) : text, kind };
}
const shown = (l) => (ui.level.value !== "problems" || l.kind === "error" || l.kind === "warn")
  && (!ui.find.value.trim() || l.text.toLowerCase().includes(ui.find.value.trim().toLowerCase()));
const row = (l) => h("div", { class: `cn-line ${l.kind}` }, h("time", { text: clock(l.at) }), h("span", { text: l.text }));
const atEnd = () => ui.log.scrollHeight - ui.log.scrollTop - ui.log.clientHeight < 60;
const toEnd = () => { ui.log.scrollTop = ui.log.scrollHeight; ui.jump.hidden = true; };

function drawLog() {
  const rows = lines.filter(shown).map(row);
  ui.log.replaceChildren(...(rows.length ? rows : [h("p", { class: "text-3", text: lines.length ? "Nothing matches." : "The log shows up here." })]));
  toEnd();
}
function addLines(more) {
  const follow = atEnd(), wasEmpty = !ui.log.querySelector(".cn-line");
  lines.push(...more);
  if (lines.length > KEEP) lines = lines.slice(-KEEP);
  const rows = more.filter(shown).map(row);
  if (!rows.length) return;
  if (wasEmpty) ui.log.replaceChildren();
  ui.log.append(...rows);
  if (follow) {
    while (ui.log.childElementCount > KEEP) ui.log.firstChild.remove();
    toEnd();
  } else ui.jump.hidden = false;
}

// ---------- tabs ----------
function consoleTab() {
  ui.find = h("input", { class: "input", type: "search", placeholder: "Search the log", "aria-label": "Search the log", oninput: drawLog });
  ui.level = h("select", { class: "input", "aria-label": "Show", onchange: drawLog }, h("option", { value: "all", text: "Everything" }), h("option", { value: "problems", text: "Only problems" }));
  ui.log = h("div", { class: "cn-log", role: "log", "aria-live": "off", tabindex: "0", "aria-label": "Server log", onscroll: () => { if (atEnd()) ui.jump.hidden = true; } });
  ui.jump = h("button", { class: "btn btn-primary btn-sm cn-new", type: "button", text: "Newest lines", hidden: true, onclick: toEnd });
  const past = [];
  let at = 0;
  const cmd = h("input", { class: "input", placeholder: "Type a command, e.g. time set day", "aria-label": "Command", maxlength: 500, autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
  cmd.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    at = Math.max(0, Math.min(past.length, at + (e.key === "ArrowUp" ? -1 : 1)));
    cmd.value = past[at] || "";
  });
  const send = async (text) => {
    await act("cmd", { text });
    addLines([{ at: Date.now(), text: `> ${text}`, kind: "typed" }]);
  };
  const form = h("form", { class: "cn-send" }, cmd, h("button", { class: "btn btn-primary", type: "submit", text: "Send" }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = cmd.value.trim();
    if (!text) return;
    if (/^\/?stop$/i.test(text)) { cmd.value = ""; powerDialog("stop"); return; }
    try { await send(text); past.push(text); at = past.length; cmd.value = ""; } catch (err) { toast(err.message); }
  });
  const askThen = (title, label, placeholder, make) => () => {
    const input = h("input", { class: "input", id: "cn-ask", maxlength: 200, placeholder });
    openDialog({ title, body: field(label, input), actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => {
      const v = input.value.replace(/["\n]/g, "").trim();
      if (!v) throw new Error("Fill this in first.");
      await send(make(v));
    } }] });
    input.focus();
  };
  ui.players = h("section", { class: "panel" });
  const plain = (text) => () => send(text).catch((e) => toast(e.message));
  return h("div", { class: "cn-live" },
    h("section", { class: "panel cn-term" }, h("div", { class: "cn-bar" }, ui.find, ui.level), h("div", { class: "cn-logwrap" }, ui.log, ui.jump), form,
      h("div", { class: "cn-quick" },
        btn("Say something", askThen("Say something in game", "Message", "e.g. Event in 10 minutes!", (v) => `say ${v}`)),
        btn("Allow a player", askThen("Add to the allowlist", "Gamertag", "e.g. Steve1234", (v) => `allowlist add "${v}"`)),
        btn("Make it day", plain("time set day")), btn("Clear weather", plain("weather clear")), btn("Who's on", plain("list")))),
    ui.players);
}

async function drawPlayers() {
  if (!ui.players) return;
  const d = await getJson("/api/online").catch(() => null);
  const list = d?.players || [];
  const on = status?.game?.state === "active";
  ui.players.replaceChildren(h("h2", { text: on && list.length ? `Playing now (${list.length})` : "Playing now" }), on && list.length
    ? h("ul", { class: "cn-list" }, ...list.map((p) => h("li", {}, h("div", { class: "cn-who" }, h("img", { src: p.head, alt: "" }), h("span", { text: p.name })),
      btn("Kick", () => {
        const why = h("input", { class: "input", id: "cn-kick", maxlength: 100, placeholder: "Optional" });
        openDialog({ title: `Kick ${p.name}?`, body: h("div", {}, para("They're moved out of the server and can join again."), h("div", { style: "margin-top:12px" }, field("Reason they see", why))),
          actions: [{ label: "Cancel" }, { label: "Kick", kind: "danger", onClick: async () => { await act("cmd", { text: `kick "${p.name}" ${why.value.replace(/\n/g, " ").trim()}`.trim() }); } }] });
      }, "ghost"))))
    : h("p", { class: "text-3", text: on ? "Nobody is on right now." : "The server is off." }));
}

function installsTab() {
  const pick = (accept, fn) => {
    const input = h("input", { type: "file", accept, hidden: true });
    input.addEventListener("change", () => fn(input));
    return input;
  };
  // phones often don't know these file types, so every file can be picked and the name is checked here
  const plug = pick("", (i) => uploadAndRun(i, "plugin", /^endstone_[\w.+!-]+\.whl$/i, "Choose the plugin file: it starts with endstone_ and ends with .whl."));
  const pack = pick("", (i) => uploadAndRun(i, "addon", /\.(mcaddon|mcpack)$/i, "Choose a .mcaddon or .mcpack file."));
  ui.plugins = h("ul", { class: "cn-list" });
  ui.old = h("div");
  ui.endstone = h("p", { class: "text-2" });
  return h("div", { class: "cn-two" },
    h("section", { class: "panel" }, h("h2", { text: "Plugins" }), para("Upload a new GalaxyLink (.whl). The old version is swapped out and kept, so you can go back."),
      h("div", { class: "cn-row" }, btn("Upload a plugin", () => plug.click(), "primary"), plug), ui.plugins, ui.old),
    h("div", { class: "cn-stack" },
      h("section", { class: "panel" }, h("h2", { text: "Add-ons" }), para("Upload GalaxySMP.mcaddon. Players download the new blocks and icons when they join."),
        h("div", { class: "cn-row" }, btn("Upload an add-on", () => pack.click(), "primary"), pack)),
      h("section", { class: "panel" }, h("h2", { text: "Minecraft version" }), ui.endstone,
        h("div", { class: "cn-row" }, btn("Update", () => confirmAct("Update Minecraft and Endstone?", "This installs the newest version and restarts the server. Do it when Minecraft updated and players can't join any more. There's no button to go back to the version before.", "Update", "endstone")))),
      h("section", { class: "panel" }, h("h2", { text: "Files" }), para("Settings, worlds and everything else on the server."),
        h("div", { class: "cn-row" }, h("a", { class: "btn btn-secondary btn-sm", href: "https://files.galaxymc.us", target: "_blank", rel: "noopener", text: "Open Files" })))));
}

function backupsTab() {
  ui.copies = h("div");
  ui.worlds = h("section", { class: "panel" }, h("h2", { text: "World" }), h("p", { class: "text-3", text: "Loading…" }));
  return h("div", { class: "cn-two" }, ui.worlds,
    h("section", { class: "panel" }, h("h2", { text: "Economy" }), para("Money, plots, homes, shops and cars. A checked copy is saved every hour."),
      h("div", { class: "cn-row" }, btn("Save a copy now", () => tryAct("db_save"), "primary")), ui.copies));
}
async function drawWorlds() {
  let d;
  try { d = await getJson("/api/panel/backups"); } catch (e) { ui.worlds.replaceChildren(h("h2", { text: "World" }), h("p", { class: "text-3", text: e.message })); return; }
  const send = async (body) => { const r = await postJson("/api/panel/backups", body); toast(r.message); drawWorlds(); };
  ui.worlds.replaceChildren(h("h2", { text: "World" }), para("The map and everyone's inventories. A copy is saved every night at 4 AM New York time."),
    h("div", { class: "cn-row" }, btn("Back up now", () => send({ action: "now" }).catch((e) => toast(e.message)), "primary")),
    d.backups.length ? h("ul", { class: "cn-list" }, ...d.backups.map((b) => h("li", {}, h("div", {}, h("b", { text: nice(b.at) }), h("span", { class: "text-3 small", text: ` · ${size(b.size)}` })),
      btn("Restore", () => openDialog({ title: "Put this world back?", body: para(`The world goes back to how it was on ${nice(b.at)}. The server downloads it first; then press Restart to finish. The world you have now is kept as a copy.`),
        actions: [{ label: "Cancel" }, { label: "Restore", kind: "danger", onClick: () => send({ action: "restore", key: b.key }) }] }), "ghost"))))
      : h("p", { class: "text-3", style: "margin-top:12px", text: "No copies yet. The first one is made tonight." }));
}

function xboxTab() {
  ui.xbox = h("section", { class: "panel" });
  return ui.xbox;
}

function toolsTab() {
  ui.helper = h("p", { class: "text-2" });
  ui.helperBtn = btn("Update the helper", () => act("self_update").then(() => toast("Updating. The console reconnects in a few seconds.")).catch((e) => toast(e.message)), "primary");
  return h("div", { class: "cn-two" },
    h("section", { class: "panel" }, h("h2", { text: "Health check" }), para("Looks at the world, plugins, economy file and settings. It changes nothing."),
      h("div", { class: "cn-row" }, btn("Check now", () => tryAct("check"), "primary"))),
    h("section", { class: "panel" }, h("h2", { text: "Repair the economy file" }), para("Only when the health check says economy.db isn't ok. The server stops for a few minutes, and the old file is kept."),
      h("div", { class: "cn-row" }, btn("Repair", () => confirmAct("Repair the economy file?", "The server stops for a few minutes while the file is rebuilt. If it can't be repaired, nothing is changed.", "Repair", "db_fix")))),
    h("section", { class: "panel" }, h("h2", { text: "Update the server tools" }), para("Runs the setup again to get fixes for the server's own tools and Ubuntu updates. It keeps your world, plugins and settings."),
      h("div", { class: "cn-row" }, btn("Update the tools", () => confirmAct("Update the server tools?", "The server restarts, so everyone is moved out for a minute or two.", "Update", "tools", {}, "primary")))),
    h("section", { class: "panel" }, h("h2", { text: "Link to this website" }), ui.helper,
      h("div", { class: "cn-row" }, ui.helperBtn, btn("Unlink", () => openDialog({ title: "Unlink the server?", body: para("The game keeps running, but this page can't control it until you run a new command on the server."),
        actions: [{ label: "Cancel" }, { label: "Unlink", kind: "danger", onClick: async () => { const r = await postJson("/api/console/unlink"); toast(r.message); } }] }), "ghost"))));
}

const TABS = { console: ["Console", consoleTab], installs: ["Install", installsTab], backups: ["Backups", backupsTab], xbox: ["Xbox", xboxTab], tools: ["Tools", toolsTab] };

function build() {
  built = true;
  ui.top = h("section", { class: "panel cn-top" });
  ui.dot = h("span", { class: "cn-dot" }); ui.state = h("b"); ui.sub = h("span", { class: "text-3 small" });
  ui.start = btn("Start", () => tryAct("start"), "primary", false);
  ui.restart = btn("Restart", () => powerDialog("restart"), "secondary", false);
  ui.stop = btn("Stop", () => powerDialog("stop"), "danger", false);
  ui.meters = h("div", { class: "cn-meters" });
  ui.top.append(h("div", { class: "cn-state", role: "status" }, ui.dot, h("div", {}, ui.state, ui.sub)), h("div", { class: "cn-row" }, ui.start, ui.restart, ui.stop), ui.meters);
  ui.jobs = h("div", { class: "cn-stack", hidden: true });
  ui.tabs = h("div", { class: "cn-tabs", role: "tablist", "aria-label": "Console sections" });
  ui.panels = {};
  const body = h("div");
  for (const [key, [name, make]] of Object.entries(TABS)) {
    ui.tabs.append(h("button", { type: "button", role: "tab", "data-key": key, id: `cn-tab-${key}`, "aria-controls": `cn-${key}`, text: name, onclick: () => pickTab(key) }));
    body.append(ui.panels[key] = h("div", { role: "tabpanel", id: `cn-${key}`, "aria-labelledby": `cn-tab-${key}` }, make()));
  }
  root.replaceChildren(h("div", { class: "cn-stack" }, ui.top, ui.jobs, ui.tabs, body));
  const wanted = location.hash.slice(1);
  pickTab(TABS[wanted] ? wanted : tab);
  drawLog(); drawPlayers();
}
function pickTab(key) {
  tab = key;
  history.replaceState(null, "", key === "console" ? location.pathname : `#${key}`);
  for (const b of ui.tabs.children) b.setAttribute("aria-selected", String(b.dataset.key === key));
  for (const [k, p] of Object.entries(ui.panels)) p.hidden = k !== key;
  if (key === "backups") drawWorlds();
  if (key === "console") toEnd();
}

// ---------- drawing what the server says ----------
const busy = () => jobs.game?.state === "running";
function meter(name, used, total, text) {
  const v = total ? Math.round((used / total) * 100) : 0;
  const m = h("div", { class: `cn-meter${v >= 90 ? " high" : ""}` }, h("div", {}, h("span", { text: name }), h("b", { text })), h("i"));
  m.style.setProperty("--v", `${v}%`);
  return m;
}
// Only redraw a list when it changed, so a button doesn't move away under a finger.
const last = {};
function redraw(name, data, draw) {
  const now = JSON.stringify(data);
  if (last[name] === now) return;
  last[name] = now;
  draw();
}

function drawStatus() {
  const online = link?.online, g = status?.game;
  const on = online && g?.state === "active", starting = online && g && ((on && !g.ready) || g.state === "activating"), stopping = g?.state === "deactivating";
  const [dot, title] = !online ? ["", "Not connected"] : !g ? ["", "Loading…"] : stopping ? ["busy", "Stopping"] : starting ? ["busy", "Starting"] : on ? ["on", "Online"] : g.state === "failed" ? ["off", "Crashed"] : ["off", "Off"];
  ui.dot.className = `cn-dot ${dot}`;
  ui.state.textContent = title;
  ui.sub.textContent = !online ? `The server's helper isn't answering${link?.lastSeen ? ` (last seen ${nice(link.lastSeen)})` : ""}. The machine may be off or restarting.`
    : on ? `For ${howLong(g.uptime || 0)}` : g?.state === "activating" ? "It stopped and is starting again by itself" : g ? "Players can't join" : "";
  ui.start.hidden = !online || !g || on || g.state === "activating";
  ui.restart.hidden = !on;
  ui.stop.hidden = !online || !g || (!on && g.state !== "activating");
  for (const b of [ui.start, ui.restart, ui.stop]) b.disabled = busy();
  const m = online && status?.machine;
  ui.meters.hidden = !m;
  if (m) ui.meters.replaceChildren(meter("Processor", m.cpu || 0, 100, m.cpu == null ? "…" : `${m.cpu}%`), meter("Memory", m.memUsed, m.memTotal, ofTotal(m.memUsed, m.memTotal)),
    meter("Disk", m.diskUsed, m.diskTotal, ofTotal(m.diskUsed, m.diskTotal)));
  if (!status) return;
  redraw("plugins", [status.plugins, status.oldPlugins], () => {
    ui.plugins.replaceChildren(...(status.plugins || []).map((p) => h("li", {}, h("div", {}, h("b", { text: p.name }), h("div", { class: "text-3 small", text: `Installed ${nice(p.at)}` })))));
    ui.old.replaceChildren(...(status.oldPlugins?.length ? [h("details", { style: "margin-top:12px" }, h("summary", { text: "Older versions" }), h("ul", { class: "cn-list", style: "margin-top:8px" },
      ...status.oldPlugins.map((n) => h("li", {}, h("div", { text: n }), btn("Go back", () => confirmAct("Go back to this version?", `${n} replaces the version you have now, and the server restarts.`, "Go back", "plugin_back", { name: n }, "primary"), "ghost")))))] : []));
  });
  redraw("copies", [status.copies, status.badCopies], () => {
    const c = status.copies || [];
    const item = (x) => h("li", {}, h("div", {}, h("b", { text: nice(x.at) }), h("span", { class: "text-3 small", text: ` · ${size(x.size)}` })),
      btn("Restore", () => confirmAct("Put this economy copy back?", `Money, plots, homes and shops go back to how they were on ${nice(x.at)}. Everything players earned or bought since then is lost. The server restarts, and the file you have now is kept.`, "Restore", "db_restore", { name: x.name }), "ghost"));
    ui.copies.replaceChildren(...[
      status.badCopies ? h("p", { class: "note warn small", style: "margin-top:12px", text: "Some copies didn't pass their check. Run the health check in Tools." }) : null,
      c.length ? h("ul", { class: "cn-list", style: "margin-top:12px" }, ...c.slice(0, 5).map(item)) : h("p", { class: "text-3", style: "margin-top:12px", text: "No copies yet." }),
      c.length > 5 ? h("details", { style: "margin-top:10px" }, h("summary", { text: `Older copies (${c.length - 5})` }), h("ul", { class: "cn-list", style: "margin-top:8px" }, ...c.slice(5).map(item))) : null].filter(Boolean));
  });
  ui.endstone.textContent = status.endstone ? `Endstone ${status.endstone} is installed.` : "";
  redraw("xbox", [status.xbox?.exists, status.xbox?.state], () => {
    const x = status.xbox || {}, xOn = x.state === "active";
    ui.xbox.replaceChildren(h("div", { class: "cn-row", style: "margin:0 0 6px;justify-content:space-between" }, h("h2", { style: "margin:0", text: "Xbox Broadcast" }),
      h("span", { class: `sg-status ${xOn ? "done" : "declined"}`, text: xOn ? "On" : x.exists ? "Off" : "Not set up" })),
    para("Players add the server's Xbox account as a friend and join from the Friends tab. It works on Xbox, PlayStation, Switch and phones."),
    h("div", { class: "cn-row" }, x.exists ? null : btn("Set it up", () => tryAct("xbox"), "primary"),
      x.exists ? btn(xOn ? "Turn off" : "Turn on", () => tryAct("xbox_power", { on: !xOn }), xOn ? "secondary" : "primary") : null,
      x.exists ? btn("Update and restart it", () => tryAct("xbox")) : null,
      x.exists ? btn("Use another account", () => confirmAct("Sign in with another account?", "The account it uses now is forgotten, and you get a code to sign in with a different one.", "Continue", "xbox", { fresh: true }, "primary"), "ghost") : null));
  });
  const old = status.version < LATEST_HELPER;
  ui.helper.textContent = `The helper on your server is ${old ? "out of date" : "up to date"}.${link?.linkedAt ? ` Linked on ${nice(link.linkedAt)}.` : ""}`;
  ui.helperBtn.hidden = !old;
}

function drawJobs() {
  const list = Object.values(jobs).filter((j) => !seen.has(j.id));
  ui.jobs.hidden = !list.length;
  const label = { running: ["planned", "Working"], done: ["done", "Done"], failed: ["declined", "Didn't work"], cancelled: ["open", "Cancelled"] };
  ui.jobs.replaceChildren(...list.map((j) => {
    const [cls, text] = label[j.state];
    const out = h("pre", { tabindex: "0", text: j.lines.join("\n") });
    requestAnimationFrame(() => { out.scrollTop = out.scrollHeight; });
    return h("section", { class: "panel cn-job", role: "status" },
      h("div", { class: "cn-head" }, h("h2", { text: j.title }), h("div", { class: "cn-row" }, h("span", { class: `sg-status ${cls}`, text }),
        j.cancelable ? btn("Cancel", () => tryAct("cancel")) : null,
        j.state !== "running" ? btn("Close", () => { seen.add(j.id); drawJobs(); }, "ghost") : null)),
      j.note ? h("p", { class: j.state === "failed" ? "note warn" : "text-2", style: "margin-top:10px", text: j.note }) : null,
      j.link || j.code ? h("div", { class: "cn-signin" }, para("Sign in to the Xbox account the server should use, with its email and password. Enter this code:"),
        j.code ? h("span", { class: "cn-code", text: j.code }) : null,
        h("div", { class: "cn-row" }, h("a", { class: "btn btn-primary", href: /^https:\/\//.test(j.link || "") ? j.link : "https://www.microsoft.com/link", target: "_blank", rel: "noopener", text: "Open the sign-in page" }),
          j.code ? btn("Copy the code", () => copyText(j.code), "secondary", false) : null)) : null,
      j.lines.length ? out : null);
  }));
}

// ---------- linking the server (once) ----------
function linkPage() {
  const box = h("div");
  const get = btn("Get my command", async () => {
    try {
      const r = await postJson("/api/console/link");
      box.replaceChildren(h("code", { class: "cn-cmd", text: r.command }), h("div", { class: "cn-row" }, btn("Copy the command", () => copyText(r.command), "primary", false),
        h("span", { class: "text-3 small", text: `Works once, until ${new Date(r.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` })),
      h("ol", { class: "cn-steps" }, h("li", { text: "Open the terminal on your server, the same way as before." }), h("li", { text: "Paste the command and press Enter. It takes under a minute." }),
        h("li", { text: "Come back here. This page opens by itself." })));
    } catch (e) { toast(e.message); }
  }, "primary", false);
  box.append(h("div", { class: "cn-row", style: "margin-top:14px" }, get));
  root.replaceChildren(h("section", { class: "panel" }, h("h2", { text: "Link your server" }),
    para("One last command connects your server to this page. After that you can start, stop, update and back it up from here. The game keeps running while you do this."), box));
}

function drawAll() {
  if (!link) return;
  if (!link.linked) { built = false; Object.keys(last).forEach((k) => delete last[k]); if (root.dataset.view !== "link") { root.dataset.view = "link"; linkPage(); } return; }
  root.dataset.view = "console";
  if (!built) build();
  drawStatus(); drawJobs();
}

// ---------- the connection ----------
let wait = 1000;
function connect() {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/console/ws`);
  let alive = Date.now();
  const beat = setInterval(() => { if (Date.now() - alive > 45_000) ws.close(); else if (ws.readyState === 1) ws.send("ping"); }, 15_000);
  ws.onmessage = (e) => {
    alive = Date.now(); wait = 1000;
    if (e.data === "pong") return;
    const m = JSON.parse(e.data);
    if (m.type === "link") { link = m; if (!m.online) jobs = {}; drawAll(); }
    else if (m.type === "status") { const was = status?.game?.state; status = m; drawAll(); if (was !== m.game.state) drawPlayers(); }
    else if (m.type === "snapshot") {
      lines = m.lines.map(parse); status = m.status; jobs = Object.fromEntries(m.jobs.map((j) => [lane(j), j]));
      for (const j of m.jobs) if (j.state !== "running" && Date.now() - j.at > 10 * 60e3) seen.add(j.id);
      drawAll(); if (built) drawLog();
    } else if (m.type === "log") { if (built) addLines(m.lines.map(parse)); else lines.push(...m.lines.map(parse)); }
    else if (m.type === "job") { jobs[lane(m.job)] = m.job; drawAll(); if (m.job.kind === "db_save" && m.job.state === "done") toast("Copy saved."); }
  };
  ws.onclose = () => {
    clearInterval(beat);
    if (link) { link = { ...link, online: false }; if (built) { drawStatus(); ui.sub.textContent = "Connecting to the website again…"; } }
    setTimeout(async () => {
      const me = await getJson("/api/me").catch(() => undefined);
      if (me && !me.user?.owner) { location.reload(); return; }
      connect();
    }, wait);
    wait = Math.min(wait * 2, 30_000);
  };
}
const lane = (j) => (j.kind.startsWith("xbox") ? "xbox" : "game");

(async () => {
  const me = await getJson("/api/me").catch(() => null);
  if (!me?.user?.owner) {
    root.replaceChildren(h("section", { class: "panel" }, h("h2", { text: me?.user ? "Owner only" : "Sign in first" }),
      para(me?.user ? "Only the owner of GalaxySMP can use the server console." : "The server console is for the owner of GalaxySMP. Sign in, then open this page again."),
      h("div", { class: "cn-row" }, h("a", { class: "btn btn-primary", href: "/community", text: me?.user ? "Back to the community" : "Sign in" }))));
    return;
  }
  connect();
  setInterval(() => { if (built && !document.hidden) drawPlayers(); }, 20_000);
})();
