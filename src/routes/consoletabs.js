// The server console's tabs that read the website's own records (owner only): Users, Activity, the performance charts,
// known problems, and Schedules (things the server does by itself at set times, run by the website every 5 minutes).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { headUrlFor } from "./heads.js";
import { requireOwner } from "./servercontrol.js";
import { sameSite, askConsole } from "./serverconsole.js";
import { toPlugin } from "./economy.js";
import { dueAt } from "../lib/schedules.js";

const ms = (d) => (d ? new Date(d).getTime() : null);

// GET /api/console/users: everyone who ever joined, and the latest visits
export async function users(request, env) {
  await requireOwner(request, env);
  const sql = getDb(env);
  const [players, visits] = await Promise.all([
    sql`SELECT p.xuid, p.gamertag, p.is_op, p.head_at, p.gamerpic_at, p.first_seen, p.last_seen, p.online_at, p.playtime_s, rk.name AS rank_name,
               p.online_at > now() - interval '3 minutes' AS online,
               (SELECT kind FROM game_punishments g WHERE g.xuid = p.xuid AND g.kind IN ('ban', 'unban') ORDER BY g.id DESC LIMIT 1) AS ban_state,
               (SELECT count(*)::int FROM player_sessions s WHERE s.xuid = p.xuid) AS visits
          FROM players p LEFT JOIN player_top_rank pr ON pr.xuid = p.xuid LEFT JOIN ranks rk ON rk.id = pr.rank_id
         ORDER BY online DESC NULLS LAST, greatest(p.online_at, p.last_seen) DESC NULLS LAST LIMIT 1000`,
    sql`SELECT s.xuid, p.gamertag, p.head_at, p.gamerpic_at, s.started_at, s.ended_at, s.ended_at > now() - interval '150 seconds' AS online
          FROM player_sessions s JOIN players p ON p.xuid = s.xuid ORDER BY s.started_at DESC LIMIT 60`,
  ]);
  return json({
    ok: true,
    players: players.map((p) => ({ xuid: p.xuid, name: p.gamertag, head: headUrlFor(p), op: Boolean(p.is_op), rank: p.rank_name || null, online: Boolean(p.online), banned: p.ban_state === "ban",
      first: ms(p.first_seen), last: Math.max(ms(p.online_at) || 0, ms(p.last_seen) || 0) || null, hours: Math.round(Number(p.playtime_s || 0) / 360) / 10, visits: p.visits })),
    visits: visits.map((v) => ({ xuid: v.xuid, name: v.gamertag, head: headUrlFor(v), from: ms(v.started_at), to: v.online ? null : ms(v.ended_at) })),
  });
}

// GET /api/console/visits?xuid=: one player's visits (the rest comes from /api/mod/players/:xuid)
export async function visitsOf(request, env, ctx, url) {
  await requireOwner(request, env);
  const rows = await getDb(env)`SELECT started_at, ended_at, ended_at > now() - interval '150 seconds' AS online FROM player_sessions
                                 WHERE xuid = ${String(url.searchParams.get("xuid") || "")} ORDER BY started_at DESC LIMIT 15`;
  return json({ ok: true, visits: rows.map((v) => ({ from: ms(v.started_at), to: v.online ? null : ms(v.ended_at) })) });
}

// GET /api/console/activity?show=all|server|players: what was done, by whom, and the server's starts and stops
export async function activity(request, env, ctx, url) {
  await requireOwner(request, env);
  const sql = getDb(env), show = url.searchParams.get("show") || "all";
  const server = show !== "players", people = show !== "server";
  const [log, events] = await Promise.all([
    sql`SELECT a.action, a.created_at, u.username, left(coalesce(a.details->>'player', a.details->>'name', a.details->>'path', a.details->>'command'), 200) AS what,
               left(coalesce(a.details->>'reason', a.details->>'result'), 200) AS reason FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
         WHERE (${server} AND (a.action LIKE 'console.%' OR a.action LIKE 'server_control.%' OR a.action LIKE 'backup.%' OR a.action IN ('server.crash', 'schedule.run')))
            OR (${people} AND (a.action LIKE 'allowlist.%' OR a.action LIKE 'game.%'))
         ORDER BY a.id DESC LIMIT 150`,
    server ? sql`SELECT kind, at FROM server_events WHERE kind IN ('start', 'stop') ORDER BY id DESC LIMIT 60` : [],
  ]);
  const out = log.map((r) => ({ at: ms(r.created_at), kind: r.action, by: r.username || null, what: r.what || null, reason: r.reason || null }))
    .concat(events.map((e) => ({ at: ms(e.at), kind: `event.${e.kind}`, by: null })));
  out.sort((a, b) => b.at - a.at);
  return json({ ok: true, items: out.slice(0, 150) });
}

// GET /api/console/graph?hours=1|24|72: players, speed, processor and memory over time (measured by the plugin every minute)
export async function graph(request, env, ctx, url) {
  await requireOwner(request, env);
  const hours = [1, 24, 72].includes(Number(url.searchParams.get("hours"))) ? Number(url.searchParams.get("hours")) : 24;
  const step = { 1: 60, 24: 600, 72: 1800 }[hours];
  const rows = await getDb(env)`
    SELECT floor(extract(epoch FROM at) / ${step}::int)::bigint * ${step}::int AS t, max((data->>'players')::numeric)::float AS players, avg((data->>'avgTps')::numeric)::float AS tps,
           avg((data->>'cpuPct')::numeric)::float AS cpu, avg((data->'memory'->>'server')::numeric)::float AS mem
      FROM server_health WHERE at > now() - make_interval(hours => ${hours}::int) GROUP BY 1 ORDER BY 1`;
  const round = (v, d = 1) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
  return json({ ok: true, hours, step, points: rows.map((r) => ({ t: Number(r.t) * 1000, players: r.players, tps: round(r.tps), cpu: round(r.cpu, 0), mem: round(r.mem, 0) })) });
}

// GET /api/console/problems, POST { sig } or { all: true }: errors the plugin noticed; "fixed" hides one until it happens again
export async function problems(request, env) {
  await requireOwner(request, env);
  const rows = await getDb(env)`SELECT sig, message, count, first_at, last_at FROM server_errors WHERE fixed_at IS NULL ORDER BY last_at DESC LIMIT 50`;
  return json({ ok: true, problems: rows.map((r) => ({ sig: r.sig, text: String(r.message).trim().slice(0, 300), count: r.count, first: ms(r.first_at), last: ms(r.last_at) })) });
}
export async function fixProblem(request, env) {
  sameSite(request, new URL(request.url));
  await requireOwner(request, env);
  const b = await readJson(request), sql = getDb(env);
  if (b.all === true) await sql`UPDATE server_errors SET fixed_at = now() WHERE fixed_at IS NULL`;
  else await sql`UPDATE server_errors SET fixed_at = now() WHERE sig = ${String(b.sig || "")}`;
  return json({ ok: true });
}

// ---------- schedules ----------
const KINDS = { restart: "Restart", cmd: "Send a command", db_save: "Save an economy copy", backup: "Back up the world" };
const MAX = 20;
export async function schedules(request, env) {
  await requireOwner(request, env);
  const rows = await getDb(env)`SELECT * FROM server_schedules ORDER BY id`;
  return json({ ok: true, schedules: rows.map((r) => ({ id: r.id, kind: r.kind, text: r.text, days: r.days, times: r.times, enabled: r.enabled, last: ms(r.last_at), result: r.last_result })) });
}

// POST /api/console/schedules { id?, kind, text, days, times, enabled } or { id, delete: true }
export async function saveSchedule(request, env) {
  sameSite(request, new URL(request.url));
  const user = await requireOwner(request, env);
  const b = await readJson(request), sql = getDb(env), id = Number(b.id) || null;
  const note = (action, name) => sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, ${`console.${action}`}, ${JSON.stringify({ name })}::jsonb)`;
  if (b.delete) {
    const [gone] = await sql`DELETE FROM server_schedules WHERE id = ${id} RETURNING kind`;
    if (gone) await note("schedule_delete", KINDS[gone.kind]);
    return json({ ok: true });
  }
  if (!Object.hasOwn(KINDS, b.kind)) throw new HttpError(400, "Choose what should happen.");
  const text = b.kind === "cmd" ? String(b.text || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/^\//, "").slice(0, 300) : "";
  if (b.kind === "cmd" && !text) throw new HttpError(400, "Type the command.");
  if (/^stop$/i.test(text)) throw new HttpError(400, "Stopping can't be scheduled, because nothing would start the server again.");
  const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  const times = [...new Set((Array.isArray(b.times) ? b.times : []).map(String))].filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).sort().slice(0, 24);
  if (!days.length) throw new HttpError(400, "Choose at least one day.");
  if (!times.length) throw new HttpError(400, "Add at least one time.");
  const enabled = b.enabled !== false;
  if (id) {
    const [r] = await sql`UPDATE server_schedules SET kind = ${b.kind}, text = ${text}, days = ${days}::int[], times = ${times}::text[], enabled = ${enabled}, changed_at = now() WHERE id = ${id} RETURNING id`;
    if (!r) throw new HttpError(404, "That schedule is gone.");
  } else {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM server_schedules`;
    if (n >= MAX) throw new HttpError(400, `You can have ${MAX} schedules.`);
    await sql`INSERT INTO server_schedules (kind, text, days, times, enabled) VALUES (${b.kind}, ${text}, ${days}::int[], ${times}::text[], ${enabled})`;
  }
  await note("schedule_save", KINDS[b.kind]);
  return json({ ok: true });
}

// Every 5 minutes (src/worker.js)
export async function runSchedules(env, now = Date.now()) {
  const sql = getDb(env);
  const due = (await sql`SELECT * FROM server_schedules WHERE enabled`).filter((s) => dueAt(s, now));
  if (!due.length) return;
  // a restart goes last, so a copy or a command planned for the same time still gets its turn
  due.sort((a, b) => (a.kind === "restart") - (b.kind === "restart"));
  const { link, snap } = await askConsole(env, "/report");
  const on = snap?.status?.game?.state === "active";
  for (const s of due) {
    const [mine] = await sql`UPDATE server_schedules SET last_at = to_timestamp(${dueAt(s, now) / 1000}), last_result = 'Started'
                              WHERE id = ${s.id} AND (last_at IS NULL OR last_at < to_timestamp(${dueAt(s, now) / 1000})) RETURNING id`;
    if (!mine) continue;           // another run took it
    let result;
    try {
      if (s.kind === "backup") result = await toPlugin(env, { type: "backup_now" }) ? "Done" : "Skipped, the server was off";
      else if (!link.online) result = "Skipped, the server wasn't connected";
      else if (!on && s.kind !== "db_save") result = "Skipped, the server was off";
      else {
        const r = await askConsole(env, "/do", { action: s.kind, args: s.kind === "restart" ? { warn: 300 } : s.kind === "cmd" ? { text: s.text } : {} });
        result = r.ok ? "Done" : `Didn't work: ${r.error}`;
      }
    } catch (e) { console.error("schedule failed", s.id, e); result = "Didn't work"; }
    await sql`UPDATE server_schedules SET last_result = ${result.slice(0, 200)} WHERE id = ${s.id}`;
    await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (NULL, 'schedule.run', ${JSON.stringify({ name: KINDS[s.kind], result })}::jsonb)`;
  }
}
