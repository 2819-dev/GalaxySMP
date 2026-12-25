// The server console's tabs around the players and the server's settings: Users, Schedules, Settings, Activity, the charts and
// the known problems. console.js does the connection to the server and gives every tab the helpers in `c`.
import { h, openDialog, postJson, getJson, field, select, lengthField } from "/js/dialog.js";
import { toast, iconEl } from "/js/site.js";
import { setupServerControl } from "/js/servercontrol-panel.js";

const failed = (e) => toast(e.message);
const seg = (options, now, pick) => {
  const box = h("div", { class: "cn-seg", role: "group", "aria-label": "Show" }, ...options.map(([k, text]) =>
    h("button", { type: "button", "data-show": k, "aria-pressed": String(k === now), text, onclick: () => { for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset.show === k)); pick(k); } })));
  return box;
};
// The parts of the website's Control Panel that are about the game server, drawn here instead (servercontrol-panel.js).
function serverPanels(parts) {
  const box = h("div", { class: "cn-stack cn-panels" }), loaders = {};
  setupServerControl({ loaders, toast, box, parts });
  return { box, load: () => loaders.serverctl() };
}

// ---------- Users ----------
export function usersTab(c) {
  let d = null, show = "all", allowed = null;
  const list = h("ul", { class: "cn-list cn-users" }), visits = h("ul", { class: "cn-list" }), count = h("p", { class: "cn-sum" });
  const find = h("input", { class: "input", type: "search", placeholder: "Search players", "aria-label": "Search players", oninput: () => draw() });
  const head = (p) => h("img", { src: p.head, alt: "", loading: "lazy" });

  const allow = (body, after) => postJson("/api/panel/allowlist", body).then((r) => { toast(r.message); allowed = null; after?.(); load(); });
  function addPlayer() {
    const name = h("input", { class: "input", id: "cn-ask", maxlength: 16, placeholder: "e.g. Steve1234" });
    openDialog({ title: "Let someone join", body: field("Gamertag", name, "Only players on the allowlist can join."), actions: [{ label: "Cancel" }, { label: "Add", kind: "primary", onClick: async () => {
      if (!name.value.trim()) throw new Error("Type a gamertag.");
      await allow({ action: "add", name: name.value });
    } }] });
    name.focus();
  }
  const line = (p) => h("li", {}, h("button", { type: "button", class: "cn-user", onclick: () => open(p) }, head(p),
    h("span", { class: "cn-user-name" }, h("b", { text: p.name }), h("small", {}, h("i", { class: `cn-dot ${p.online ? "on" : ""}` }), p.online ? "Playing now" : p.last ? `Last on ${c.ago(p.last)}` : "Hasn't played yet")),
    h("span", { class: "cn-user-fact" }, h("b", { text: `${p.hours} h` }), h("small", { text: "played" })),
    h("span", { class: "cn-user-fact cn-wide" }, h("b", { text: p.first ? new Date(p.first).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "" }), h("small", { text: "first joined" })),
    h("span", { class: "cn-tags" }, p.banned ? h("span", { class: "sg-status declined", text: "Banned" }) : null, p.op ? h("span", { class: "sg-status planned", text: "Operator" }) : null),
    iconEl("arrow")));
  async function draw() {
    if (!d) return;
    const q = find.value.trim().toLowerCase(), match = (p) => p.name.toLowerCase().includes(q);
    count.textContent = `${d.players.length} player${d.players.length === 1 ? " has" : "s have"} joined so far, ${d.players.filter((p) => p.online).length} playing now.`;
    if (show === "allow") {
      if (!allowed) {
        list.replaceChildren(h("li", { class: "cn-note", text: "Asking the server…" }));
        allowed = await getJson("/api/panel/allowlist").catch((e) => ({ connected: false, message: e.message }));
        if (show !== "allow") return;
      }
      if (!allowed.connected) { list.replaceChildren(h("li", { class: "cn-note", text: `${allowed.message} The list shows when the server is on.` })); return; }
      const names = allowed.names.filter((n) => n.toLowerCase().includes(q));
      list.replaceChildren(...(names.length ? names.map((n) => h("li", {}, h("div", { class: "cn-who" }, h("b", { text: n })), c.btn("Remove", () => openDialog({
        title: `Remove ${n} from the allowlist?`, body: c.para("They can't join until you add them again."),
        actions: [{ label: "Cancel" }, { label: "Remove", kind: "danger", onClick: () => allow({ action: "remove", name: n }) }] }), "ghost"))) : [h("li", { class: "cn-note", text: q ? "Nobody matches." : "Nobody is on the allowlist yet." })]),
      ...(allowed.missing.length && !q ? [h("li", { class: "cn-note" }, h("span", { text: `${allowed.missing.length} who played before ${allowed.missing.length === 1 ? "isn't" : "aren't"} on the list.` }), c.btn("Add them all", () => allow({ action: "add_played" }).catch(failed)))] : []));
      return;
    }
    const rows = d.players.filter((p) => match(p) && (show === "all" || (show === "on" && p.online) || (show === "ops" && p.op) || (show === "ban" && p.banned)));
    const none = { on: "Nobody is playing right now.", ops: "No operators.", ban: "Nobody is banned.", all: "Nobody has joined yet." }[show];
    list.replaceChildren(...(rows.length ? rows.map(line) : [h("li", { class: "cn-note", text: q ? "Nobody matches." : none })]));
  }
  // joins and leaves, newest first
  function drawVisits() {
    visits.replaceChildren(...(d.visits.length ? d.visits.slice(0, 30).map((v) => h("li", {}, h("button", { type: "button", class: "cn-user", onclick: () => open(d.players.find((p) => p.xuid === v.xuid) || v) }, head(v),
      h("span", { class: "cn-user-name" }, h("b", { text: v.name }), h("small", { text: c.nice(v.from) })),
      h("small", { class: "cn-stay", text: v.to ? `${c.howLong(Math.max(60, (v.to - v.from) / 1000))}` : "Playing now" })))) : [h("li", { class: "cn-note", text: "Nobody has joined yet." })]));
  }
  async function load() {
    try { d = await getJson("/api/console/users"); } catch (e) { list.replaceChildren(h("li", { class: "cn-note", text: e.message })); return; }
    draw(); c.redraw("visits", d.visits, drawVisits);
  }

  // one player: the facts, and everything you can do with them
  async function open(p) {
    let info, seen;
    try { [info, seen] = await Promise.all([getJson(`/api/mod/players/${encodeURIComponent(p.xuid)}`), getJson(`/api/console/visits?xuid=${encodeURIComponent(p.xuid)}`)]); } catch (e) { failed(e); return; }
    const x = info.player, name = x.name;
    let dlg;
    const go = (action, body, done) => postJson(`/api/mod/players/${encodeURIComponent(x.xuid)}/${action}`, body).then((r) => { toast(r.message || done); load(); });
    const then = (fn) => () => { dlg.close(); fn(); };
    const punish = (action, title, text, label, { length = false, needs = false } = {}) => then(() => {
      const why = h("input", { class: "input", id: "cn-why", maxlength: 200, placeholder: needs ? "What did they do?" : "Optional" });
      const time = length ? lengthField("cn-len", action === "ban" ? "perm" : 60, action === "ban" ? [["perm", "For good"]] : []) : null;
      openDialog({ title, body: h("div", { class: "cn-stack" }, c.para(text), field("Reason they see", why), time?.el || null),
        actions: [{ label: "Cancel" }, { label, kind: "danger", onClick: () => go(action, { reason: why.value, minutes: time ? time.value() : null }, "Done.") }] });
      why.focus();
    });
    const tell = then(() => {
      const text = h("input", { class: "input", id: "cn-tell", maxlength: 200 });
      openDialog({ title: `Message ${name}`, body: field("Only they see it, in the game's chat", text), actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => {
        const v = text.value.replace(/\n/g, " ").trim();
        if (!v) throw new Error("Type a message first.");
        await c.act("cmd", { text: `tell "${name}" ${v}` }); toast("Sent.");
      } }] });
      text.focus();
    });
    const op = then(() => openDialog({ title: x.op ? `Remove ${name} as operator?` : `Make ${name} an operator?`,
      body: c.para(x.op ? "They can't use operator commands any more." : "Operators can use every command in the game, such as giving items and changing the world. Only do this for people you trust fully."),
      actions: [{ label: "Cancel" }, { label: x.op ? "Remove" : "Make operator", kind: x.op ? "danger" : "primary", onClick: () => go("setop", { op: !x.op }) }] }));
    const note = then(() => {
      const text = h("textarea", { class: "input", id: "cn-note", rows: 3, maxlength: 500 });
      openDialog({ title: `Note about ${name}`, body: field("Only staff can read it", text), actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => go("note", { body: text.value }, "Note saved.") }] });
      text.focus();
    });
    const fact = (k, v) => h("div", {}, h("dt", { text: k }), h("dd", { text: v }));
    const last = info.history.find((y) => y.kind === "mute" || y.kind === "unmute");
    const muted = last?.kind === "mute" && new Date(last.at).getTime() + (last.minutes || 60) * 60e3 > Date.now();
    const HISTORY = { warn: "Warned", mute: "Muted", unmute: "Unmuted", kick: "Kicked", ban: "Banned", unban: "Unbanned" };
    dlg = openDialog({ title: name, body: h("div", { class: "cn-player" },
      h("div", { class: "cn-player-top" }, h("img", { src: x.head || p.head, alt: "" }), h("div", {}, h("b", { text: x.online ? "Playing now" : x.lastSeen ? `Last on ${c.ago(new Date(x.lastSeen).getTime())}` : "Hasn't played yet" }),
        h("small", { text: [x.rank?.name, x.op ? "Operator" : null, x.banned ? "Banned" : null].filter(Boolean).join(", ") || "Player" }))),
      h("div", { class: "cn-row" },
        x.online ? c.btn("Message", tell, "primary") : null,
        x.online ? c.btn("Kick", punish("kick", `Kick ${name}?`, "They're moved out of the server and can join again.", "Kick", { needs: true })) : null,
        c.btn("Warn", punish("warn", `Warn ${name}?`, "They see the warning in the game, and it's kept in their history.", "Warn", { needs: true })),
        muted ? c.btn("Unmute", then(() => go("unmute", { reason: "" }, "They can chat again.").catch(failed))) : c.btn("Mute", punish("mute", `Mute ${name}?`, "They can't chat in the game until it ends.", "Mute", { length: true })),
        x.banned ? c.btn("Unban", then(() => go("unban", { reason: "" }, "They can join again.").catch(failed))) : c.btn("Ban", punish("ban", `Ban ${name}?`, "They're moved out and can't join.", "Ban", { length: true }), "danger"),
        c.btn(x.op ? "Remove operator" : "Make operator", op, "ghost"), c.btn("Add a note", note, "ghost")),
      h("dl", { class: "cn-facts" }, fact("Played", `${x.stats.playtimeH} h`), fact("First joined", x.firstSeen ? new Date(x.firstSeen).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "Not known"),
        fact("Money", x.money == null ? "Not known" : `$${x.money.toLocaleString([], { maximumFractionDigits: 0 })}`), fact("Warnings", String(x.warns))),
      h("h3", { text: "Latest visits" }),
      h("ul", { class: "cn-list" }, ...(seen.visits.length ? seen.visits.slice(0, 6).map((v) => h("li", {}, h("span", { text: c.nice(v.from) }), h("small", { text: v.to ? c.howLong(Math.max(60, (v.to - v.from) / 1000)) : "Playing now" }))) : [h("li", { class: "cn-note", text: "None yet." })])),
      info.history.length || info.notes.length ? h("h3", { text: "History and notes" }) : null,
      info.history.length || info.notes.length ? h("ul", { class: "cn-list" }, ...info.history.slice(0, 8).map((y) => h("li", {}, h("span", { text: `${HISTORY[y.kind] || y.kind}${y.reason ? `: ${y.reason}` : ""}` }), h("small", { text: `${y.by}, ${c.nice(y.at)}` }))),
        ...info.notes.slice(0, 8).map((y) => h("li", {}, h("span", { text: y.body }), h("small", { text: `Note by ${y.author}, ${c.nice(y.at)}` })))) : null,
      h("p", {}, h("a", { href: `/staff#players/${encodeURIComponent(x.xuid)}`, text: "Ranks, plans and everything else" }))), actions: [{ label: "Close" }] });
    dlg.dialog.classList.add("cn-wide-dialog");
  }

  const box = h("div", { class: "cn-withside" },
    h("section", { class: "cn-card" }, h("div", { class: "cn-cardhead" }, h("div", { class: "cn-split" }, h("h2", { text: "Players" }), c.ibtn("userPlus", "Let someone join", addPlayer, "primary")), count),
      h("div", { class: "cn-filters" }, seg([["all", "Everyone"], ["on", "Online"], ["ops", "Operators"], ["ban", "Banned"], ["allow", "Allowlist"]], "all", (k) => { show = k; if (k === "allow") allowed = null; draw(); }), find), list),
    c.card("Latest joins", "", visits));
  return { box, load, add: addPlayer };
}

// ---------- Schedules ----------
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WHAT = { restart: ["restart", "Restart the server", "Players get a 5 minute warning first."], backup: ["map", "Back up the world", "The server keeps the newest 3 copies."],
  db_save: ["coins", "Save an economy copy", "On top of the one that's saved every hour."], cmd: ["terminal", "Send a command", "Any command, such as say Hello!"] };
const clock12 = (t) => { const [a, m] = t.split(":").map(Number); return `${a % 12 || 12}:${String(m).padStart(2, "0")} ${a < 12 ? "AM" : "PM"}`; };
const dayText = (days) => (days.length === 7 ? "Every day" : days.join() === "1,2,3,4,5" ? "Monday to Friday" : days.join() === "0,6" ? "Weekends" : days.map((d) => DAY[d]).join(", "));
export function schedulesTab(c) {
  const list = h("ul", { class: "cn-tools" }), once = serverPanels(["restart"]);
  const save = (body) => postJson("/api/console/schedules", body).then(load);
  async function load() {
    let d;
    try { d = await getJson("/api/console/schedules"); } catch (e) { list.replaceChildren(h("li", { class: "cn-note", text: e.message })); return; }
    list.replaceChildren(...(d.schedules.length ? d.schedules.map((s) => h("li", { class: s.enabled ? "" : "cn-paused" }, iconEl(WHAT[s.kind][0]), h("div", {}, h("b", { text: s.kind === "cmd" ? s.text : WHAT[s.kind][1] }),
      h("p", { text: `${dayText(s.days)} at ${s.times.map(clock12).join(", ")}${s.enabled ? "" : ". Paused"}` }), s.last ? h("small", { text: `Last time: ${c.nice(s.last)}. ${s.result}.` }) : null),
    h("div", { class: "cn-row" }, c.btn(s.enabled ? "Pause" : "Turn on", () => save({ ...s, enabled: !s.enabled }).catch(failed)), c.btn("Change", () => edit(s)),
      c.btn("Delete", () => openDialog({ title: "Delete this schedule?", body: c.para("It won't run any more."), actions: [{ label: "Cancel" }, { label: "Delete", kind: "danger", onClick: () => save({ id: s.id, delete: true }) }] }), "ghost"))))
      : [h("li", { class: "cn-note" }, c.empty("clock", "Nothing is planned yet. For example, restart the server every morning at 5 AM."))]));
  }
  function edit(s = { kind: "restart", text: "", days: [0, 1, 2, 3, 4, 5, 6], times: ["05:00"], enabled: true }) {
    let times = [...s.times];
    const kind = select("cn-s-kind", Object.entries(WHAT).map(([k, w]) => [k, w[1]]), s.kind), hint = h("p", { class: "hint" });
    const text = h("input", { class: "input", id: "cn-s-text", maxlength: 300, value: s.text, placeholder: "e.g. say Welcome to GalaxySMP!" }), command = field("Command", text);
    const days = DAY.map((name, i) => h("label", { class: "cn-day" }, h("input", { type: "checkbox", value: i, checked: s.days.includes(i) }), h("span", { text: name.slice(0, 3) })));
    const time = h("input", { class: "input", type: "time", id: "cn-s-time", value: times.length ? "" : "05:00" }), chips = h("div", { class: "cn-row" });
    const drawTimes = () => chips.replaceChildren(...times.sort().map((t) => h("button", { type: "button", class: "cn-chip", "aria-label": `Remove ${clock12(t)}`, onclick: () => { times = times.filter((x) => x !== t); drawTimes(); } }, h("span", { text: clock12(t) }), iconEl("x"))));
    const add = () => { if (time.value && !times.includes(time.value)) times.push(time.value); time.value = ""; drawTimes(); };
    const show = () => { hint.textContent = WHAT[kind.value][2]; command.hidden = kind.value !== "cmd"; };
    kind.addEventListener("change", show); show(); drawTimes();
    openDialog({ title: s.id ? "Change the schedule" : "New schedule", body: h("div", { class: "cn-stack" }, h("div", {}, field("What should happen", kind), hint), command,
      h("fieldset", { class: "cn-days" }, h("legend", { class: "field-label", text: "Days" }), ...days),
      h("div", { class: "cn-stack", style: "gap:8px" }, field("Times (New York time)", h("div", { class: "cn-row" }, time, c.btn("Add this time", add))), chips)),
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => { add(); return save({ id: s.id, kind: kind.value, text: text.value, times, enabled: s.enabled, days: days.filter((x) => x.firstChild.checked).map((x) => Number(x.firstChild.value)) }); } }] });
  }
  const fixed = [["map", "World backup", "Every night at 4 AM New York time"], ["coins", "Economy copy", "Every hour"]];
  const box = h("div", { class: "cn-stack" },
    h("section", { class: "cn-card" }, h("div", { class: "cn-cardhead" }, h("div", { class: "cn-split" }, h("h2", { text: "Your schedules" }), c.ibtn("plus", "New schedule", () => edit(), "primary")), h("p", { text: "Things the server does by itself, within 5 minutes of the time you set." })), list),
    c.card("Always on", "", h("ul", { class: "cn-tools" }, ...fixed.map(([icon, name, when]) => h("li", {}, iconEl(icon), h("div", {}, h("b", { text: name }), h("p", { text: when })))))), once.box);
  return { box, load: () => { load(); once.load(); } };
}

// ---------- Settings (server.properties in plain words, and closing the server) ----------
const YES = [["true", "On"], ["false", "Off"]];
const PROPS = [
  ["server-name", "Server name", "text", "What players see in their server list."], ["max-players", "Most players at once", "number", "", 1, 200],
  ["allow-list", "Only players on the allowlist can join", YES, "Off lets anyone with the address join."],
  ["gamemode", "Game mode for new players", [["survival", "Survival"], ["creative", "Creative"], ["adventure", "Adventure"]]],
  ["difficulty", "Difficulty", [["peaceful", "Peaceful"], ["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]]],
  ["default-player-permission-level", "What new players may do", [["visitor", "Only look around"], ["member", "Play normally"], ["operator", "Everything (operator)"]], "Keep this on \"Play normally\"."],
  ["player-idle-timeout", "Move out players who do nothing (minutes)", "number", "0 never moves anyone out.", 0, 1440],
  ["view-distance", "View distance (chunks)", "number", "Lower is easier on the server.", 5, 96], ["tick-distance", "Active distance (chunks)", "number", "How far around players animals, crops and machines keep working. Lower is easier on the server.", 4, 12],
  ["texturepack-required", "Players must download the GalaxySMP pack", YES, "Off can make menus and blocks look wrong."],
];
export function settingsTab(c) {
  const panel = h("section", { class: "cn-card" }), site = serverPanels(["maintenance", "lockdown", "kit"]);
  const head = (text) => h("div", { class: "cn-cardhead" }, h("h2", { text: "Game settings" }), h("p", { text }));
  async function load() {
    if (panel.dataset.dirty) return;
    if (!c.online()) { panel.replaceChildren(head("These show when the server's machine is connected.")); return; }
    let d;
    try { d = await c.ask("file_open", { path: "server.properties" }); } catch (e) { panel.replaceChildren(head(e.message)); return; }
    const now = Object.fromEntries([...d.text.matchAll(/^([\w.-]+)=(.*?)\r?$/gm)].map((m) => [m[1], m[2].trim()]));
    const inputs = PROPS.filter(([key]) => key in now).map(([key, label, type, hint, min, max]) => {
      const id = `cn-p-${key}`;
      const input = Array.isArray(type) ? select(id, type.some(([v]) => v === now[key]) ? type : [[now[key], now[key]], ...type], now[key])
        : h("input", { class: "input", id, type, min, max, maxlength: 60, value: now[key] });
      return { key, label, input, min, max, node: field(label, input, hint || null) };
    });
    const saveBtn = c.btn("Save", async () => {
      const changed = inputs.filter((x) => x.input.value.trim() !== now[x.key]);
      try {
        for (const x of changed) {
          const v = x.input.value.trim();
          if (!v || /[\r\n]/.test(v)) throw new Error(`Fill in "${x.label}".`);
          if (x.min !== undefined && !(/^\d+$/.test(v) && Number(v) >= x.min && Number(v) <= x.max)) throw new Error(`"${x.label}" must be ${x.min} to ${x.max}.`);
        }
        let text = d.text;
        for (const x of changed) text = text.replace(new RegExp(`^${x.key.replace(/\./g, "\\.")}=.*?(\r?)$`, "m"), (_, end) => `${x.key}=${x.input.value.trim()}${end}`);
        await c.ask("file_write", { path: "server.properties", text, hash: d.hash });
      } catch (e) { failed(e); return; }
      delete panel.dataset.dirty; load();
      if (c.status()?.game?.state === "active") openDialog({ title: "Saved", body: c.para("The new settings start working after a restart."), actions: [{ label: "Later" }, { label: "Restart now", kind: "primary", onClick: () => { setTimeout(() => c.powerDialog("restart")); } }] });
      else toast("Saved.");
    }, "primary");
    const undo = c.btn("Undo", () => { delete panel.dataset.dirty; load(); }, "ghost");
    const mark = () => { const dirty = inputs.some((x) => x.input.value.trim() !== now[x.key]); saveBtn.disabled = undo.disabled = !dirty; if (dirty) panel.dataset.dirty = "1"; else delete panel.dataset.dirty; };
    panel.replaceChildren(head("How the Minecraft server runs. Changes start working after a restart."), h("div", { class: "cn-fields" }, ...inputs.map((x) => x.node)), h("div", { class: "cn-row" }, saveBtn, undo));
    panel.oninput = panel.onchange = mark; mark();
  }
  return { box: h("div", { class: "cn-stack" }, panel, site.box), load: () => { load(); site.load(); } };
}

// ---------- Activity ----------
const DID = {
  "console.start": ["power", "Started the server"], "console.stop": ["power", "Stopped the server"], "console.restart": ["restart", "Restarted the server"], "console.cancel": ["x", "Cancelled a restart or stop"], "console.cmd": ["terminal", "Sent a command"],
  "console.plugin": ["box", "Installed a plugin"], "console.plugin_back": ["box", "Went back to an older plugin"], "console.addon": ["box", "Installed an add-on"], "console.endstone": ["box", "Updated Minecraft"], "console.tools": ["tools", "Updated the server tools"],
  "console.db_save": ["coins", "Saved an economy copy"], "console.db_restore": ["coins", "Put an economy copy back"], "console.db_fix": ["tools", "Repaired the economy file"], "console.check": ["shield", "Ran a health check"],
  "console.xbox": ["users", "Set up Xbox Broadcast"], "console.xbox_power": ["users", "Turned Xbox Broadcast on or off"], "console.xbox_quiet": ["users", "Fixed the Xbox Broadcast setting"], "console.self_update": ["restart", "Updated the console's helper"],
  "console.old_files_remove": ["trash", "Removed the old Files site"], "console.link": ["link", "Asked for a link command"], "console.unlink": ["link", "Unlinked the server"], "console.schedule_save": ["clock", "Saved a schedule"], "console.schedule_delete": ["clock", "Deleted a schedule"],
  "console.file_open": ["file", "Opened a file"], "console.file_write": ["file", "Changed a file"], "console.file_mkdir": ["folder", "Made a folder"], "console.file_move": ["file", "Moved or renamed a file"], "console.file_delete": ["trash", "Deleted a file"],
  "console.file_restore": ["file", "Put a file back"], "console.file_put": ["upload", "Uploaded a file"], "console.file_get": ["file", "Downloaded a file"],
  "server_control.maintenance": ["lock", "Turned maintenance mode on or off"], "server_control.lockdown": ["lock", "Locked or unlocked the website"], "server_control.restart": ["clock", "Planned a restart"], "server_control.cancel-restart": ["clock", "Cancelled a planned restart"], "server_control.kit": ["gift", "Changed the welcome kit"],
  "backup.now": ["map", "Backed up the world"], "backup.saved": ["map", "World copy saved on the website"], "backup.restore": ["map", "Chose a world copy to put back"], "server.crash": ["alert", "The server crashed"], "event.start": ["power", "The server came on"], "event.stop": ["power", "The server went off"],
  "schedule.run": ["clock", "Schedule"], "allowlist.add": ["userPlus", "Added to the allowlist"], "allowlist.remove": ["user", "Removed from the allowlist"], "allowlist.add_played": ["userPlus", "Added everyone who played to the allowlist"],
  "game.warn": ["alert", "Warned"], "game.mute": ["micOff", "Muted"], "game.unmute": ["mic", "Unmuted"], "game.kick": ["logout", "Kicked"], "game.ban": ["lock", "Banned"], "game.unban": ["check", "Unbanned"], "game.op": ["key", "Made operator"], "game.deop": ["key", "Removed as operator"],
};
export function activityTab(c) {
  const list = h("ul", { class: "cn-tools cn-activity" });
  let show = "all";
  async function load() {
    let d;
    try { d = await getJson(`/api/console/activity?show=${show}`); } catch (e) { list.replaceChildren(h("li", { class: "cn-note", text: e.message })); return; }
    // the same thing several times in a row is one line
    const rows = [];
    for (const x of d.items) {
      const last = rows.at(-1);
      if (last && last.kind === x.kind && last.what === x.what && last.by === x.by && last.reason === x.reason) last.n += 1; else rows.push({ ...x, n: 1 });
    }
    list.replaceChildren(...(rows.length ? rows.map((x) => {
      const [icon, text] = DID[x.kind] || ["more", x.kind.replace(/^[a-z_]+\./, "").replace(/[_-]/g, " ")];
      return h("li", { class: x.kind === "server.crash" ? "bad" : "" }, iconEl(icon), h("div", {}, h("b", { text: `${text}${x.what ? `: ${x.what}` : ""}` }), x.reason ? h("p", { text: x.reason }) : null, h("small", { text: `${c.nice(x.at)}${x.by ? `, ${x.by}` : ""}${x.n > 1 ? ` (${x.n} times)` : ""}` })));
    }) : [h("li", { class: "cn-note", text: "Nothing yet." })]));
  }
  return { box: h("section", { class: "cn-card" }, seg([["all", "Everything"], ["server", "Server"], ["players", "Players"]], "all", (k) => { show = k; load(); }), list), load };
}

// ---------- problems GalaxyLink noticed ----------
export async function problemsDialog(c, after) {
  let d;
  try { d = await getJson("/api/console/problems"); } catch (e) { failed(e); return; }
  const fix = (body) => postJson("/api/console/problems", body).then(() => { dlg.close(); after(); });
  const dlg = openDialog({ title: "Problems", body: d.problems.length ? h("div", { class: "cn-stack" }, c.para("Errors the server wrote down. \"Seen\" hides one until it happens again."),
    h("ul", { class: "cn-list" }, ...d.problems.map((p) => h("li", {}, h("div", {}, h("b", { text: p.text }), h("small", { text: `${p.count === 1 ? "Once" : `${p.count} times`}, last ${c.nice(p.last)}` })), c.btn("Seen", () => fix({ sig: p.sig }).catch(failed), "ghost")))))
    : c.para("No problems."), actions: [...(d.problems.length ? [{ label: "Mark all as seen", onClick: () => fix({ all: true }) }] : []), { label: "Close", kind: "primary" }] });
  dlg.dialog.classList.add("cn-wide-dialog");
}

// ---------- charts: four small ones on one time line, each with its own scale ----------
const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const CHARTS = [["players", "Players", (v) => String(v), 4], ["tps", "Game speed", (v) => (v >= 19.5 ? "Full speed" : `${Math.round((v / 20) * 100)}%`), 20], ["cpu", "Processor", (v) => `${v}%`, 100], ["mem", "Memory", (v) => (v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${v} MB`), 1024]];
export function charts(c) {
  const grid = h("div", { class: "cn-charts" });
  let hours = 24;
  function draw(d) {
    if (d.points.length < 2) { grid.replaceChildren(c.empty("clock", "The charts fill up while the server is on.")); return; }
    const W = 300, H = 72, end = Date.now(), start = end - d.hours * 3600e3, x = (t) => Math.max(0, ((t - start) / (end - start)) * W);
    const when = (t) => new Date(t).toLocaleString([], d.hours > 24 ? { weekday: "short", hour: "numeric", minute: "2-digit" } : { hour: "numeric", minute: "2-digit" });
    const all = [];
    grid.replaceChildren(...CHARTS.map(([key, name, say, least]) => {
      const pts = d.points.filter((p) => p[key] != null), top = Math.max(least, ...pts.map((p) => p[key])), y = (v) => H - 3 - (v / top) * (H - 8);
      const value = h("b"), at = h("small"), svg = s("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
      // a gap in the measurements (the server was off) stays a gap
      const runs = [];
      for (const p of pts) { const r = runs.at(-1); if (r && p.t - r.at(-1).t <= d.step * 2500) r.push(p); else runs.push([p]); }
      svg.append(s("line", { x1: 0, x2: W, y1: H - 3, y2: H - 3, class: "base" }));
      for (const r of runs) {
        const line = r.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p[key]).toFixed(1)}`).join("") + (r.length === 1 ? "h1" : "");
        svg.append(s("path", { d: `${line}L${x(r.at(-1).t).toFixed(1)} ${H - 3}L${x(r[0].t).toFixed(1)} ${H - 3}Z`, class: "area" }), s("path", { d: line, class: "line" }));
      }
      const cross = s("line", { y1: 0, y2: H, class: "cross", visibility: "hidden" });
      svg.append(cross);
      const latest = pts.at(-1);
      const rest = () => { cross.setAttribute("visibility", "hidden"); value.textContent = latest ? say(latest[key]) : "No data"; at.textContent = !pts.length ? "" : key === "tps" ? `Lowest: ${say(Math.min(...pts.map((p) => p.tps)))}` : `Most: ${say(Math.max(...pts.map((p) => p[key])))}`; };
      const point = (t) => {
        const p = pts.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), pts[0]);
        if (!p) return;
        cross.setAttribute("x1", x(p.t)); cross.setAttribute("x2", x(p.t)); cross.setAttribute("visibility", "visible");
        value.textContent = say(p[key]); at.textContent = when(p.t);
      };
      all.push({ point, rest }); rest();
      const plot = h("div", { class: "cn-plot", role: "img", "aria-label": `${name}, the last ${d.hours} hours: ${value.textContent} now. ${at.textContent}.` }, svg);
      plot.addEventListener("pointermove", (e) => { const b = plot.getBoundingClientRect(); const t = start + ((e.clientX - b.left) / b.width) * (end - start); for (const a of all) a.point(t); });
      plot.addEventListener("pointerleave", () => { for (const a of all) a.rest(); });
      return h("div", { class: "cn-chart" }, h("div", { class: "cn-split" }, h("span", { text: name }), value), plot, h("div", { class: "cn-split" }, at, h("small", { text: `${when(start)} to now` })));
    }));
  }
  const load = () => getJson(`/api/console/graph?hours=${hours}`).then(draw).catch((e) => grid.replaceChildren(h("p", { text: e.message })));
  const box = h("section", { class: "cn-card" }, h("div", { class: "cn-split" }, h("h2", { text: "Performance" }), seg([["1", "1 hour"], ["24", "1 day"], ["72", "3 days"]], "24", (k) => { hours = Number(k); load(); })), grid);
  return { box, load };
}
