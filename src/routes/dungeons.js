// Co-op dungeons (2.100): a private dungeon built in the game for a party of up to 4. The game owns the run (rooms, lives,
// loot); the website keeps the record: the fastest clears per difficulty, and each player's own clears for their profile.
import { getDb } from "../lib/db.js";
import { json } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";

export const DIFFICULTIES = { easy: "Easy", normal: "Normal", hard: "Hard" };

const clip = (v, n) => String(v ?? "").slice(0, n);
const num = (v, max = 1e7) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

// ---------- from the plugin ----------
// "dungeon_run": a party cleared a dungeon. { difficulty, seconds, party, deaths, players: [{ xuid, name, deaths }] }
export async function recordRun(env, msg) {
  if (!DIFFICULTIES[msg.difficulty]) return;
  const seconds = num(msg.seconds, 3 * 3600);
  if (seconds < 5) return;   // not a real clear
  const players = (Array.isArray(msg.players) ? msg.players : []).slice(0, 4)
    .filter((p) => p && /^\d{1,20}$/.test(String(p.xuid || "")));
  if (!players.length) return;
  const sql = getDb(env);
  const party = Math.max(1, Math.min(4, num(msg.party, 4) || players.length));
  const [run] = await sql`INSERT INTO dungeon_runs (difficulty, seconds, party, deaths)
                          VALUES (${msg.difficulty}, ${seconds}, ${party}, ${num(msg.deaths, 1000)}) RETURNING id`;
  await sql.transaction(players.map((p) => sql`
    INSERT INTO dungeon_run_players (run_id, xuid, name, deaths)
    VALUES (${run.id}, ${String(p.xuid)}, ${clip(p.name, 32)}, ${num(p.deaths, 1000)})
    ON CONFLICT DO NOTHING`));
}

// ---------- for members ----------
// GET /api/dungeons/top?difficulty=easy|normal|hard&size=all|solo|team: the fastest clears (signed-in members, like profiles)
export async function top(request, env, ctx, url) {
  await requireUser(request, env);
  const difficulty = DIFFICULTIES[url.searchParams.get("difficulty")] ? url.searchParams.get("difficulty") : "normal";
  const size = ["solo", "team"].includes(url.searchParams.get("size")) ? url.searchParams.get("size") : "all";
  const sql = getDb(env);
  const rows = await sql`
    SELECT r.id, r.seconds, r.party, r.deaths, r.finished_at,
           (SELECT string_agg(p.name, ', ' ORDER BY p.name) FROM dungeon_run_players p WHERE p.run_id = r.id) AS names
      FROM dungeon_runs r
     WHERE r.difficulty = ${difficulty}
       AND (${size} = 'all' OR (${size} = 'solo' AND r.party = 1) OR (${size} = 'team' AND r.party > 1))
     ORDER BY r.seconds, r.finished_at LIMIT 20`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM dungeon_runs WHERE difficulty = ${difficulty}`;
  return json({
    ok: true, difficulty, size, total: n,
    runs: rows.map((r) => ({ seconds: r.seconds, party: r.party, deaths: r.deaths, finishedAt: r.finished_at, names: r.names || "" })),
  }, 200, { "Cache-Control": "public, max-age=60" });
}

// Dungeon numbers for a profile page.
export async function profileStats(sql, xuid) {
  const rows = await sql`
    SELECT r.difficulty, count(*)::int AS clears, min(r.seconds)::int AS best
      FROM dungeon_run_players p JOIN dungeon_runs r ON r.id = p.run_id WHERE p.xuid = ${xuid} GROUP BY r.difficulty`;
  const by = {};
  let clears = 0;
  for (const r of rows) { by[r.difficulty] = { clears: r.clears, best: r.best }; clears += r.clears; }
  return { clears, by };
}
