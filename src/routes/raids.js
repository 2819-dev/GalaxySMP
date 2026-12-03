// Boss raids (2.100): staff schedule a raid in the Events calendar, the server spawns the boss at that time, everyone fights it
// together and the website shows the live health bar, the top fighters and the history.
// The plugin owns the fight (the boss, its health, the loot); the website owns the schedule and the record.
import { can } from "../lib/perms.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { notify } from "./notify.js";
import { toPlugin } from "./economy.js";

export const BOSSES = {
  ravager: { name: "Void Ravager", blurb: "A huge horned beast from the edge of the End. It charges, so keep moving." },
  golem: { name: "Cosmic Colossus", blurb: "A slow giant made of star-metal. Every hit it lands sends you flying." },
};
const LIVE_QUIET_MINUTES = 25;   // a raid that stops reporting this long is over
const LATE_MINUTES = 30;         // a raid the server never started in this long is marked missed

const clip = (v, n) => String(v ?? "").slice(0, n);
const num = (v, max = 1e7) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
const isStaff = (u) => can(u, "post_staff_channels");

// ---------- from the plugin ----------
// "raid_state" (every few seconds while the boss is alive) and "raid_end" (won, or ran out of time).
export async function fromGame(env, msg) {
  const raidId = Number(msg.raidId);
  if (!Number.isInteger(raidId) || raidId < 1) return;
  const sql = getDb(env);
  const top = (Array.isArray(msg.top) ? msg.top : []).slice(0, 10)
    .filter((t) => t && /^\d{1,20}$/.test(String(t.xuid || ""))).map((t) => ({ xuid: String(t.xuid), name: clip(t.name, 32), damage: num(t.damage) }));
  if (msg.type === "raid_state") {
    await sql`UPDATE raids SET status = 'live', started_at = coalesce(started_at, now()), hp_max = ${num(msg.hpMax)}, hp_left = ${num(msg.hpLeft)},
                               players = ${num(msg.players, 1000)}, top = ${JSON.stringify(top)}::jsonb, updated_at = now()
               WHERE id = ${raidId} AND status IN ('scheduled', 'live')`;
    return;
  }
  if (msg.type !== "raid_end") return;
  const won = msg.result === "won";
  const fighters = (Array.isArray(msg.players) ? msg.players : []).slice(0, 200)
    .filter((p) => p && /^\d{1,20}$/.test(String(p.xuid || "")) && num(p.damage) > 0);
  const note = won ? "" : clip(msg.note, 160);
  const status = won ? "won" : (msg.result === "cancelled" ? "cancelled" : "failed");
  const [r] = await sql`
    UPDATE raids SET status = ${status}, ended_at = now(), seconds = ${num(msg.seconds, 86400)}, hp_max = coalesce(${msg.hpMax == null ? null : num(msg.hpMax)}::int, hp_max),
                     hp_left = ${num(msg.hpLeft)}, players = ${fighters.length}, note = ${note}, updated_at = now(),
                     top = ${JSON.stringify([...fighters].sort((a, b) => num(b.damage) - num(a.damage)).slice(0, 10)
                       .map((p) => ({ xuid: String(p.xuid), name: clip(p.name, 32), damage: num(p.damage) })))}::jsonb
     WHERE id = ${raidId} AND status IN ('scheduled', 'live') RETURNING id, title`;
  if (!r) return;   // already closed
  for (let i = 0; i < fighters.length; i += 50) {
    await sql.transaction(fighters.slice(i, i + 50).map((p) => sql`
      INSERT INTO raid_damage (raid_id, xuid, name, damage, hits, last_hit)
      VALUES (${raidId}, ${String(p.xuid)}, ${clip(p.name, 32)}, ${num(p.damage)}, ${num(p.hits, 100000)}, ${Boolean(p.last)})
      ON CONFLICT (raid_id, xuid) DO UPDATE SET damage = EXCLUDED.damage, hits = EXCLUDED.hits, last_hit = EXCLUDED.last_hit`));
  }
  if (won && fighters.length) {
    // a thank-you for the members who were there
    const ids = (await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ANY(${fighters.map((p) => String(p.xuid))})`).map((x) => Number(x.id));
    if (ids.length) await notify(env, ids, "events", { title: `${r.title}: defeated!`, body: "Thanks for fighting. See who dealt the most damage.", url: "/community#events", tag: `raid-${raidId}` }).catch(() => {});
  }
}

// ---------- the 5-minute timer ----------
export async function raidsTick(env, sql) {
  await sql`UPDATE raids SET status = 'failed', ended_at = now(), note = 'The server stopped reporting.'
             WHERE status = 'live' AND updated_at < now() - make_interval(mins => ${LIVE_QUIET_MINUTES})`;
  await sql`UPDATE raids SET status = 'missed', note = 'The server was not connected at start time.'
             WHERE status = 'scheduled' AND starts_at < now() - make_interval(mins => ${LATE_MINUTES})`;
  const [busy] = await sql`SELECT 1 AS x FROM raids WHERE status = 'live' LIMIT 1`;
  if (busy) return;
  const [due] = await sql`SELECT id, boss, title FROM raids WHERE status = 'scheduled' AND starts_at <= now() ORDER BY starts_at LIMIT 1`;
  if (due) await startRaid(env, sql, due);
}

async function startRaid(env, sql, r) {
  let sent = false;
  try { sent = await toPlugin(env, { type: "raid_start", raidId: Number(r.id), boss: r.boss, title: r.title }); } catch { /* server offline */ }
  if (sent) await sql`UPDATE raids SET status = 'live', started_at = now(), updated_at = now() WHERE id = ${r.id} AND status = 'scheduled'`;
  return sent;
}

// ---------- staff ----------
// POST /api/raids/schedule { boss, startsAt }: a raid in the calendar (the server starts it within 5 minutes of that time)
export async function schedule(request, env) {
  const user = await requireUser(request, env);
  if (!isStaff(user)) throw new HttpError(403, "Only staff can schedule a boss raid.");
  const body = await readJson(request);
  const boss = BOSSES[body.boss];
  if (!boss) throw new HttpError(400, "Choose a boss.");
  const starts = new Date(body.startsAt);
  if (Number.isNaN(starts.getTime())) throw new HttpError(400, "Choose when the raid starts.");
  if (starts.getTime() < Date.now() - 60000) throw new HttpError(400, "Choose a time in the future (or use Start now).");
  const sql = getDb(env);
  const title = `Boss raid: ${boss.name}`;
  const [ev] = await sql`
    INSERT INTO events (title, description, location, kind, starts_at, created_by, announced)
    VALUES (${title}, ${`Defeat the ${boss.name} together! ${boss.blurb} Everyone who helps earns loot, and the top fighters earn the most.`}, 'In game: /raid', 'raid', ${starts.toISOString()}, ${user.id}, true)
    RETURNING id`;
  const [r] = await sql`INSERT INTO raids (boss, title, starts_at, event_id, created_by) VALUES (${body.boss}, ${title}, ${starts.toISOString()}, ${ev.id}, ${user.id}) RETURNING id`;
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'raid.schedule', ${JSON.stringify({ boss: body.boss, at: starts.toISOString() })}::jsonb)`;
  if (starts > new Date()) {
    await notify(env, "all", "events", { title: `New boss raid: ${boss.name}`, body: "Tap to see when it starts and get a reminder.", url: "/community#events", tag: `event-${ev.id}` }).catch(() => {});
  }
  return json({ ok: true, id: Number(r.id) });
}

// POST /api/raids/:id/start | cancel
export async function action(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  if (!isStaff(user)) throw new HttpError(403, "Only staff can run a boss raid.");
  const sql = getDb(env);
  const id = Number(params.id);
  const [r] = await sql`SELECT id, boss, title, status, event_id FROM raids WHERE id = ${id}`;
  if (!r) throw new HttpError(404, "That raid no longer exists.");
  if (params.action === "start") {
    if (r.status !== "scheduled") throw new HttpError(400, "That raid isn't waiting to start.");
    const [busy] = await sql`SELECT 1 AS x FROM raids WHERE status = 'live' LIMIT 1`;
    if (busy) throw new HttpError(400, "A raid is already running. Wait for it to finish.");
    await sql`UPDATE raids SET starts_at = now() WHERE id = ${id}`;
    const sent = await startRaid(env, sql, r);
    if (!sent) throw new HttpError(503, "The game server isn't connected right now, so the raid couldn't start.");
    await sql`UPDATE events SET starts_at = now() WHERE id = ${r.event_id} AND starts_at > now()`;
    await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'raid.start', ${JSON.stringify({ id })}::jsonb)`;
    return json({ ok: true });
  }
  if (params.action === "cancel") {
    if (!["scheduled", "live"].includes(r.status)) throw new HttpError(400, "That raid is already over.");
    if (r.status === "live") { try { await toPlugin(env, { type: "raid_stop", raidId: id }); } catch { /* offline */ } }
    await sql`UPDATE raids SET status = 'cancelled', ended_at = now(), note = 'Cancelled by staff.' WHERE id = ${id}`;
    await sql`UPDATE events SET deleted_at = now() WHERE id = ${r.event_id}`;
    await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'raid.cancel', ${JSON.stringify({ id })}::jsonb)`;
    return json({ ok: true });
  }
  throw new HttpError(404, "Unknown action.");
}

// ---------- for members ----------
const bossOut = (key) => ({ key, name: BOSSES[key]?.name || key, blurb: BOSSES[key]?.blurb || "" });
const topOut = (list, me) => (Array.isArray(list) ? list : []).slice(0, 10).map((t, i) => ({ rank: i + 1, name: t.name, damage: Number(t.damage) || 0, you: Boolean(me && t.xuid === me) }));

// GET /api/raids: what's live, what's next, what happened (signed-in members)
export async function list(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const [mine] = await sql`SELECT p.xuid FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  const xuid = mine?.xuid || null;
  const [live] = await sql`SELECT id, boss, title, hp_max, hp_left, players, top, started_at, updated_at FROM raids WHERE status = 'live' ORDER BY started_at DESC LIMIT 1`;
  const upcoming = await sql`SELECT id, boss, title, starts_at, event_id FROM raids WHERE status = 'scheduled' AND starts_at > now() - interval '30 minutes' ORDER BY starts_at LIMIT 5`;
  const recent = await sql`SELECT id, boss, title, status, ended_at, seconds, players, hp_max, top FROM raids WHERE status IN ('won', 'failed') ORDER BY ended_at DESC LIMIT 8`;
  let totals = { raids: 0, wins: 0, damage: 0 };
  if (xuid) {
    const [t] = await sql`SELECT count(*)::int AS raids, count(*) FILTER (WHERE r.status = 'won')::int AS wins, coalesce(sum(d.damage), 0)::bigint AS damage
                             FROM raid_damage d JOIN raids r ON r.id = d.raid_id WHERE d.xuid = ${xuid}`;
    totals = { raids: t.raids, wins: t.wins, damage: Number(t.damage) };
  }
  return json({
    ok: true, canManage: isStaff(user), bosses: Object.keys(BOSSES).map(bossOut), now: new Date().toISOString(),
    live: live ? { id: Number(live.id), ...bossOut(live.boss), title: live.title, hpMax: live.hp_max || 0, hpLeft: live.hp_left ?? live.hp_max ?? 0,
                   players: live.players, startedAt: live.started_at, top: topOut(live.top, xuid) } : null,
    upcoming: upcoming.map((r) => ({ id: Number(r.id), eventId: r.event_id ? Number(r.event_id) : null, ...bossOut(r.boss), title: r.title, startsAt: r.starts_at })),
    recent: recent.map((r) => ({ id: Number(r.id), ...bossOut(r.boss), title: r.title, won: r.status === "won", endedAt: r.ended_at, seconds: r.seconds,
                                 players: r.players, hpMax: r.hp_max || 0, top: topOut(r.top, xuid).slice(0, 3) })),
    mine: totals,
  }, 200, { "Cache-Control": "no-store" });
}

// GET /api/raids/top?range=week|all: the most damage dealt to bosses
export async function top(request, env, ctx, url) {
  await requireUser(request, env);
  const sql = getDb(env);
  const week = url.searchParams.get("range") === "week";
  const rows = week
    ? await sql`SELECT d.xuid, max(d.name) AS name, sum(d.damage)::bigint AS damage, count(*)::int AS raids, count(*) FILTER (WHERE r.status = 'won')::int AS wins
                  FROM raid_damage d JOIN raids r ON r.id = d.raid_id WHERE r.ended_at >= date_trunc('week', now()) GROUP BY d.xuid ORDER BY damage DESC LIMIT 20`
    : await sql`SELECT d.xuid, max(d.name) AS name, sum(d.damage)::bigint AS damage, count(*)::int AS raids, count(*) FILTER (WHERE r.status = 'won')::int AS wins
                  FROM raid_damage d JOIN raids r ON r.id = d.raid_id GROUP BY d.xuid ORDER BY damage DESC LIMIT 20`;
  return json({ ok: true, range: week ? "week" : "all", players: rows.map((r) => ({ name: r.name, damage: Number(r.damage), raids: r.raids, wins: r.wins })) },
    200, { "Cache-Control": "public, max-age=60" });
}

// Raid numbers for a profile page.
export async function profileStats(sql, xuid) {
  const [t] = await sql`SELECT count(*)::int AS raids, count(*) FILTER (WHERE r.status = 'won')::int AS wins, coalesce(sum(d.damage), 0)::bigint AS damage,
                               count(*) FILTER (WHERE d.last_hit)::int AS last_hits
                          FROM raid_damage d JOIN raids r ON r.id = d.raid_id WHERE d.xuid = ${xuid}`;
  return { raids: t.raids, wins: t.wins, damage: Number(t.damage), lastHits: t.last_hits };
}
