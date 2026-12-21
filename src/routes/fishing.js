// Fishing tournaments: timed contests in game with prizes for the biggest catch.
//   * Staff schedule one (name, start, how long, up to three prizes paid by the server). The game server gets the
//     list (on connect and whenever it changes) and runs it by itself: it announces the start, and while it runs every
//     fish a player reels in with a fishing rod gets a size and weight (GalaxyLink fishing.py) and is sent here.
//   * A player's best catch is their entry; the heaviest fish wins. Results show while it runs and after.
//   * When it ends (checked every 5 minutes), the top three get their prizes in game and everyone is told.
// Lives in Community > #Events > Fishing; in game /fishing shows the one running now (or the next one).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { notify } from "./notify.js";
import { toPlugin } from "./economy.js";
import { checkSecret } from "./plugin.js";
import { isStaff, dollars, num, myPlayer, gamePlayer, filtered, optional, userIdsOf } from "./funcommon.js";

import { FISH } from "../lib/funmath.js";
export { FISH };
const MAX_PRIZE = 5_000_000;     // $50,000 a place
const URL = (id) => `/community#events/fishing${id ? `/${id}` : ""}`;

import { ranking } from "../lib/funmath.js";
export { ranking };

function tOut(t, extra = {}) {
  const now = Date.now();
  const s = new Date(t.starts_at).getTime(), e = new Date(t.ends_at).getTime();
  return { id: Number(t.id), title: t.title, about: t.about, startsAt: t.starts_at, endsAt: t.ends_at, prizes: (t.prizes || []).map(Number),
    status: t.status === "scheduled" ? (now >= e ? "ending" : now >= s ? "live" : "upcoming") : t.status, results: t.results || [], ...extra };
}

// What the game server needs: tournaments that haven't ended.
export async function fishingState(sql) {
  const rows = await sql`SELECT id, title, starts_at, ends_at, prizes FROM fishing_tournaments WHERE status = 'scheduled' AND ends_at > now() - interval '5 minutes' ORDER BY starts_at LIMIT 10`;
  return { type: "fishing", tournaments: rows.map((t) => ({ id: Number(t.id), title: t.title, start: Math.floor(new Date(t.starts_at) / 1000), end: Math.floor(new Date(t.ends_at) / 1000), prizes: (t.prizes || []).map(Number) })) };
}
async function sync(env, sql) {
  await toPlugin(env, await fishingState(sql)).catch(() => {});
}

// GET /api/fishing
export async function list(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const open = await sql`SELECT * FROM fishing_tournaments WHERE status = 'scheduled' ORDER BY starts_at LIMIT 10`;
  const past = await sql`SELECT * FROM fishing_tournaments WHERE status = 'done' ORDER BY ends_at DESC LIMIT 8`;
  const out = [];
  for (const t of open) {
    const live = new Date(t.starts_at) <= new Date();
    const board = live ? ranking(await sql`SELECT xuid, name, fish, length_cm, weight_g, caught_at FROM fishing_catches WHERE tournament_id = ${t.id}`) : [];
    out.push(tOut(t, { board: board.slice(0, 20), mine: me ? board.find((r) => r.xuid === me.xuid) || null : null }));
  }
  return json({ ok: true, fish: FISH, me: { linked: Boolean(me), staff: isStaff(user), xuid: me?.xuid || null }, tournaments: out, past: past.map((t) => tOut(t)), limits: { prize: MAX_PRIZE } },
    200, { "Cache-Control": "no-store" });
}

// POST /api/fishing { action: "create" | "cancel", ... }   (staff)
export async function act(request, env) {
  const user = await requireUser(request, env);
  if (!isStaff(user)) throw new HttpError(403, "Only staff can run fishing tournaments.");
  await rateLimit(env, "AUTH_LIMITER", `fishing:${user.id}`);
  const sql = getDb(env);
  const b = await readJson(request);
  if (b.action === "create") {
    const title = (await filtered(sql, String(b.title || "").replace(/\s+/g, " ").trim(), 60, "tournament's name"));
    if (title.length < 3) throw new HttpError(400, "Give it a name (at least 3 characters).");
    const about = await optional(sql, b.about, 400, "details");
    const starts = new Date(b.startsAt);
    if (Number.isNaN(starts.getTime())) throw new HttpError(400, "Choose when it starts.");
    if (starts < Date.now() - 60e3) throw new HttpError(400, "Pick a start time from now on.");
    const minutes = Math.round(Number(b.minutes));
    if (!(minutes >= 5 && minutes <= 240)) throw new HttpError(400, "A tournament lasts 5 to 240 minutes.");
    const prizes = (Array.isArray(b.prizes) ? b.prizes : []).slice(0, 3).map((p) => Math.round(Number(p) || 0));
    if (prizes.some((p) => p < 0 || p > MAX_PRIZE)) throw new HttpError(400, `A prize can be up to ${dollars(MAX_PRIZE)}.`);
    while (prizes.length && !prizes[prizes.length - 1]) prizes.pop();
    const ends = new Date(starts.getTime() + minutes * 60e3);
    const [clash] = await sql`SELECT id FROM fishing_tournaments WHERE status = 'scheduled' AND starts_at < ${ends.toISOString()} AND ends_at > ${starts.toISOString()}`;
    if (clash) throw new HttpError(409, "Another fishing tournament runs at that time.");
    const [row] = await sql`INSERT INTO fishing_tournaments (title, about, starts_at, ends_at, prizes, created_by)
                             VALUES (${title}, ${about}, ${starts.toISOString()}, ${ends.toISOString()}, ${JSON.stringify(prizes)}::jsonb, ${user.id}) RETURNING id`;
    await sync(env, sql);
    if (b.notify) await notify(env, "all", "events", { title: `Fishing tournament: ${title}`, body: `Biggest catch wins${prizes[0] ? ` ${dollars(prizes[0])}` : ""}. Bring a fishing rod!`, url: URL(row.id), tag: `fish-${row.id}` }).catch(() => {});
    return json({ ok: true, message: `${title} is scheduled. The server runs it by itself.` });
  }
  if (b.action === "cancel") {
    const [t] = await sql`UPDATE fishing_tournaments SET status = 'cancelled' WHERE id = ${Math.floor(Number(b.id) || 0)} AND status = 'scheduled' RETURNING title`;
    if (!t) throw new HttpError(404, "That tournament isn't scheduled.");
    await sync(env, sql);
    await toPlugin(env, { type: "announce", text: `The fishing tournament "${t.title}" was cancelled.`, by: "Fishing" }).catch(() => {});
    return json({ ok: true, message: "Cancelled." });
  }
  throw new HttpError(400, "Unknown action.");
}

// Every 5 minutes: finishes tournaments that ended (results, prizes, news).
export async function tick(env) {
  const sql = getDb(env);
  const ended = await sql`SELECT * FROM fishing_tournaments WHERE status = 'scheduled' AND ends_at <= now() - interval '1 minute' LIMIT 5`;
  for (const t of ended) {
    const board = ranking(await sql`SELECT xuid, name, fish, length_cm, weight_g, caught_at FROM fishing_catches WHERE tournament_id = ${t.id}`);
    const prizes = (t.prizes || []).map(Number);
    const results = board.slice(0, 10).map((r) => ({ ...r, prize: prizes[r.place - 1] || 0 }));
    const [ok] = await sql`UPDATE fishing_tournaments SET status = 'done', results = ${JSON.stringify(results)}::jsonb WHERE id = ${t.id} AND status = 'scheduled' RETURNING id`;
    if (!ok) continue;
    for (const r of results) {
      if (r.prize > 0) await sql`INSERT INTO game_rewards (xuid, name, cents, reason) VALUES (${r.xuid}, ${r.name}, ${r.prize}::bigint, ${`${t.title}: place ${r.place} (${r.fishName}, ${(r.weight / 1000).toFixed(2)} kg)`})`;
    }
    if (results.some((r) => r.prize > 0)) {
      const { sendRewards } = await import("./rewards.js");
      await sendRewards(env, sql).catch(() => {});
    }
    const w = results[0];
    const text = w ? `${t.title} is over! ${w.name} wins with a ${(w.weight / 1000).toFixed(2)} kg ${w.fishName.toLowerCase()} (${w.length} cm).` : `${t.title} is over. Nobody caught anything!`;
    await toPlugin(env, { type: "announce", text, by: "Fishing" }).catch(() => {});
    const ids = await userIdsOf(sql, results.map((r) => r.xuid));
    if (ids.length) await notify(env, ids, "events", { title: `${t.title}: results`, body: text, url: URL(t.id), tag: `fish-${t.id}` }).catch(() => {});
  }
  if (ended.length) await sync(env, sql);
}

// POST /api/plugin/fishing { action: "catch" | "board", tournamentId, xuid, name, fish, length, weight, ref }
export async function plugin(request, env) {
  await checkSecret(request, env);
  const sql = getDb(env);
  const b = await readJson(request);
  const [t] = await sql`SELECT * FROM fishing_tournaments WHERE id = ${Math.floor(Number(b.tournamentId) || 0)} AND status = 'scheduled'`;
  if (!t) return json({ ok: false, error: "That tournament isn't running." }, 404);
  if (b.action === "catch") {
    const now = Date.now();
    if (now < new Date(t.starts_at).getTime() - 60e3 || now > new Date(t.ends_at).getTime() + 120e3) throw new HttpError(409, "That tournament isn't running.");
    const who = await gamePlayer(sql, b);
    const fish = FISH[b.fish] ? b.fish : null;
    const length = Math.round(Number(b.length) * 10) / 10, weight = Math.round(Number(b.weight));
    if (!fish || !(length > 0 && length <= 300) || !(weight > 0 && weight <= 100_000)) throw new HttpError(400, "That catch doesn't look right.");
    const ref = String(b.ref || "").slice(0, 60) || `${who.xuid}-${now}`;
    await sql`INSERT INTO fishing_catches (tournament_id, xuid, name, fish, length_cm, weight_g, ref) VALUES (${t.id}, ${who.xuid}, ${who.name}, ${fish}, ${length}, ${weight}, ${ref}) ON CONFLICT (ref) DO NOTHING`;
  }
  const board = ranking(await sql`SELECT xuid, name, fish, length_cm, weight_g, caught_at FROM fishing_catches WHERE tournament_id = ${t.id}`);
  const x = String(b.xuid || "");
  return json({ ok: true, board: board.slice(0, 10), mine: board.find((r) => r.xuid === x) || null, players: board.length });
}
