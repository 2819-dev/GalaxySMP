// Player stats (sent by the server), leaderboards and public player profiles.
import { can } from "../lib/perms.js";
import { bannerUrl } from "./uploads.js";
import { postTimeline } from "./feed.js";
import { badgesFor } from "./badges.js";
import { rankOf } from "../chat/messages.js";
import { displayRank, loadPlanPriority } from "./ranks.js";
import PLANS from "../../endstone-plugin/src/endstone_galaxylink/plans.json";
import { INTEREST_NAME } from "./onboarding.js";
import { requireUser, getUser } from "../lib/auth.js";
import { getDb } from "../lib/db.js";
import { json, HttpError } from "../lib/http.js";
import { headUrlFor } from "./heads.js";

const BOARDS = {
  money: { col: "balance_cents", title: "Richest Players" },
  playtime: { col: "playtime_s", title: "Most Playtime" },
  mined: { col: "mined", title: "Top Miners" },
  placed: { col: "placed", title: "Top Builders" },
  streak: { col: "best_streak", title: "Longest Daily Streak" },
  achievements: { col: "cardinality(achievements)", title: "Most Achievements" },
  bw_wins: { col: "bw_wins", title: "Bedwars Wins" },
  bw_finals: { col: "bw_finals", title: "Bedwars Final Kills" },
  bw_beds: { col: "bw_beds", title: "Bedwars Beds Broken" },
  contest_wins: { col: "contest_wins", title: "Build Contest Wins" },
  pvp_rating: { col: "pvp_rating", title: "Top PvP Rating" },
  pvp_wins: { col: "pvp_wins", title: "PvP Duel Wins" },
  pvp_kills: { col: "pvp_kills", title: "PvP Kills" },
};
const PVP_KITS = ["potion", "classic", "sumo", "boxing", "build"];
const ONLINE_SECONDS = 150;
const STREAK_MILESTONES = [30, 50, 100, 200, 365];
const n = (v) => Math.max(0, Math.round(Number(v) || 0));

// First Steps in game (newplayer.py): which steps are done, as stored in players.first_steps
export function firstSteps(v) {
  if (!v || typeof v !== "object" || !Array.isArray(v.done)) return null;
  const total = Math.max(1, Math.min(10, Math.round(Number(v.total) || 4)));
  return JSON.stringify({ done: v.done.map((k) => String(k).slice(0, 20)).slice(0, total), total, finished: Boolean(v.finished) });
}

// ---------- from the server (through the live connection) ----------
export async function recordStats(env, list, online) {
  const players = (Array.isArray(list) ? list : []).filter((p) => p && /^\d{1,20}$/.test(String(p.xuid || ""))).slice(0, 500);
  const onlineIds = (Array.isArray(online) ? online : []).map(String).filter((x) => /^\d{1,20}$/.test(x)).slice(0, 500);
  const sql = getDb(env);
  // achievements they didn't have before go on #Timeline
  const before = new Map((await sql`SELECT xuid, achievements FROM players WHERE xuid = ANY(${players.map((p) => String(p.xuid))})`)
    .map((r) => [r.xuid, new Set(r.achievements || [])]));
  for (let i = 0; i < players.length; i += 100) {
    await sql.transaction(players.slice(i, i + 100).map((p) => {
      const ach = (Array.isArray(p.achievements) ? p.achievements : []).map((a) => String(a).slice(0, 40)).slice(0, 200);
      const bw = p.bedwars && typeof p.bedwars === "object" ? p.bedwars : {};
      const pv = p.pvp && typeof p.pvp === "object" ? p.pvp : {};
      const ratings = Object.fromEntries(Object.entries(pv.ratings && typeof pv.ratings === "object" ? pv.ratings : {})
        .filter(([k]) => PVP_KITS.includes(k)).map(([k, v]) => [k, Math.max(0, Math.min(5000, Math.round(Number(v) || 0)))]));
      return sql`
        INSERT INTO players (xuid, gamertag, playtime_s, mined, placed, kills, deaths, quests_done, streak, best_streak, achievements, stats_at,
                             bw_games, bw_wins, bw_kills, bw_finals, bw_beds,
                             pvp_kills, pvp_deaths, pvp_wins, pvp_losses, pvp_best_streak, pvp_rating, pvp_events, pvp_paid_wins, pvp_ratings)
        VALUES (${String(p.xuid)}, ${String(p.name || "Player").slice(0, 32)}, ${n(p.playtime)}, ${n(p.mined)}, ${n(p.placed)}, ${n(p.kills)},
                ${n(p.deaths)}, ${n(p.quests)}, ${n(p.streak)}, ${n(p.best)}, ${ach}, now(),
                ${n(bw.games)}, ${n(bw.wins)}, ${n(bw.kills)}, ${n(bw.finals)}, ${n(bw.beds)},
                ${n(pv.kills)}, ${n(pv.deaths)}, ${n(pv.wins)}, ${n(pv.losses)}, ${n(pv.bestStreak)}, ${n(pv.rating)}, ${n(pv.events)}, ${n(pv.paidWins)},
                ${JSON.stringify(ratings)}::jsonb)
        ON CONFLICT (xuid) DO UPDATE SET playtime_s = EXCLUDED.playtime_s, mined = EXCLUDED.mined, placed = EXCLUDED.placed,
          bw_games = EXCLUDED.bw_games, bw_wins = EXCLUDED.bw_wins, bw_kills = EXCLUDED.bw_kills, bw_finals = EXCLUDED.bw_finals, bw_beds = EXCLUDED.bw_beds,
          pvp_kills = EXCLUDED.pvp_kills, pvp_deaths = EXCLUDED.pvp_deaths, pvp_wins = EXCLUDED.pvp_wins, pvp_losses = EXCLUDED.pvp_losses,
          pvp_best_streak = EXCLUDED.pvp_best_streak, pvp_rating = EXCLUDED.pvp_rating, pvp_events = EXCLUDED.pvp_events,
          pvp_paid_wins = EXCLUDED.pvp_paid_wins, pvp_ratings = EXCLUDED.pvp_ratings,
          kills = EXCLUDED.kills, deaths = EXCLUDED.deaths, quests_done = EXCLUDED.quests_done, streak = EXCLUDED.streak,
          best_streak = EXCLUDED.best_streak, achievements = EXCLUDED.achievements, stats_at = now(),
          gamertag = CASE WHEN ${Boolean(p.name)} THEN EXCLUDED.gamertag ELSE players.gamertag END,
          last_daily = coalesce(${/^\d{4}-\d{2}-\d{2}$/.test(String(p.lastDaily || "")) ? p.lastDaily : null}::date, players.last_daily),
          freezes = coalesce(${p.freezes == null ? null : n(p.freezes)}::int, players.freezes),
          streak_log = coalesce(${p.streakLog && typeof p.streakLog === "object" ? JSON.stringify(Object.fromEntries(Object.entries(p.streakLog)
            .filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && ["played", "frozen"].includes(v)).slice(-21))) : null}::jsonb, players.streak_log),
          first_steps = coalesce(${firstSteps(p.firstSteps)}::jsonb, players.first_steps)`;
    }));
  }
  // streak milestones go on #Timeline (once per streak: the dedupe key has the day it was reached)
  for (const p of players) {
    const st = n(p.streak);
    if (STREAK_MILESTONES.includes(st) && /^\d{4}-\d{2}-\d{2}$/.test(String(p.lastDaily || ""))) {
      await postTimeline(sql, { kind: "streak", xuid: String(p.xuid), name: String(p.name || "A player"), title: `reached a ${st}-day streak`,
        detail: "Claimed the daily reward every day.", icon: "flame", dedupe: `streak:${p.xuid}:${st}:${p.lastDaily}` });
    }
  }
  if (onlineIds.length) {
    // session_start: when they joined this time (for "Playing for 1h 20m" on their profile)
    await sql`UPDATE players SET session_start = CASE WHEN online_at IS NULL OR online_at < now() - interval '150 seconds' OR session_start IS NULL
                                                     THEN now() ELSE session_start END,
                                 online_at = now() WHERE xuid = ANY(${onlineIds})`;
  }
  await recordHistory(sql, players.map((p) => String(p.xuid)), onlineIds).catch((e) => console.error("history failed", e));
  if (onlineIds.length) {
    await import("./friendstreaks.js").then((m) => m.updateOnline(env, sql, onlineIds)).catch((e) => console.error("friend streaks failed", e));
  }
  const defs = new Map((await achievementDefs(sql)).map((a) => [a.id, a]));
  for (const p of players) {
    const had = before.get(String(p.xuid));
    if (!had) continue;  // first time we hear about them: their first join is posted instead
    const fresh = (Array.isArray(p.achievements) ? p.achievements : []).map(String).filter((a) => !had.has(a) && a !== "welcome" && defs.has(a));
    if (!fresh.length) continue;
    const name = String(p.name || "A player").slice(0, 32);
    if (fresh.length === 1) {
      const a = defs.get(fresh[0]);
      await postTimeline(sql, { kind: "achievement", xuid: String(p.xuid), name, title: `unlocked ${a.name}`, detail: a.desc || "", icon: "trophy2", dedupe: `ach:${p.xuid}:${a.id}` });
    } else {
      await postTimeline(sql, { kind: "achievement", xuid: String(p.xuid), name, title: `unlocked ${fresh.length} achievements`,
        detail: fresh.map((x) => defs.get(x).name).join(", "), icon: "trophy2", dedupe: `ach:${p.xuid}:${fresh.sort().join(",")}` });
    }
  }
}

// Timeline and charts: one stats row per player per day, play sessions, and server uptime.
// The server sends stats every minute while it's running (even with nobody online).
async function recordHistory(sql, changed, onlineIds) {
  const ids = [...new Set([...changed, ...onlineIds])];
  if (ids.length) {
    await sql`
      INSERT INTO player_stats_daily (xuid, day, playtime_s, balance_cents, mined, placed, kills, quests, achievements, bw_wins, bw_kills)
      SELECT xuid, (now() AT TIME ZONE 'America/New_York')::date, coalesce(playtime_s, 0), coalesce(balance_cents, 0), coalesce(mined, 0), coalesce(placed, 0),
             coalesce(kills, 0), coalesce(quests_done, 0), coalesce(cardinality(achievements), 0), coalesce(bw_wins, 0), coalesce(bw_kills, 0)
        FROM players WHERE xuid = ANY(${ids})
      ON CONFLICT (xuid, day) DO UPDATE SET playtime_s = EXCLUDED.playtime_s, balance_cents = EXCLUDED.balance_cents, mined = EXCLUDED.mined, placed = EXCLUDED.placed,
        kills = EXCLUDED.kills, quests = EXCLUDED.quests, achievements = EXCLUDED.achievements, bw_wins = EXCLUDED.bw_wins, bw_kills = EXCLUDED.bw_kills`;
  }
  if (onlineIds.length) {
    const extended = await sql`
      UPDATE player_sessions s SET ended_at = now()
        FROM (SELECT DISTINCT ON (xuid) id, ended_at FROM player_sessions WHERE xuid = ANY(${onlineIds}) ORDER BY xuid, ended_at DESC) last
       WHERE s.id = last.id AND last.ended_at > now() - interval '150 seconds'
      RETURNING s.xuid`;
    const have = new Set(extended.map((r) => r.xuid));
    const fresh = onlineIds.filter((x) => !have.has(x));
    if (fresh.length) {
      await sql`INSERT INTO player_sessions (xuid, started_at, ended_at)
                SELECT x, now(), now() FROM unnest(${fresh}::text[]) x WHERE EXISTS (SELECT 1 FROM players p WHERE p.xuid = x)`;
    }
  }
  const [up] = await sql`
    UPDATE server_uptime SET ended_at = now(), peak = greatest(peak, ${onlineIds.length})
     WHERE id = (SELECT id FROM server_uptime ORDER BY ended_at DESC LIMIT 1) AND ended_at > now() - interval '150 seconds'
    RETURNING id`;
  if (!up) await sql`INSERT INTO server_uptime (started_at, ended_at, peak) VALUES (now(), now(), ${onlineIds.length})`;
}

// GET /api/players/:name/history: daily playtime, money, mined and placed (last 60 days).
export async function playerHistory(request, env, ctx, url, params) {
  await requireUser(request, env);  // profiles are for signed-in members
  const sql = getDb(env);
  const rows = await sql`
    SELECT d.day, d.playtime_s, d.balance_cents, d.mined, d.placed FROM player_stats_daily d JOIN players p ON p.xuid = d.xuid
     WHERE lower(p.gamertag) = lower(${String(params.name).replace(/^\./, "").slice(0, 32)}) AND d.day > now()::date - 60
     ORDER BY d.day`;
  return json({ ok: true, days: rows.map((r) => ({ day: String(r.day instanceof Date ? r.day.toISOString() : r.day).slice(0, 10), playtime: Number(r.playtime_s), money: Number(r.balance_cents), mined: Number(r.mined), placed: Number(r.placed) })) });
}

// GET /api/timeline?days=7: server uptime, who played when, and busiest hours (like a Realm's timeline).
export async function timeline(request, env, ctx, url) {
  const signedIn = Boolean(await getUser(request, env));
  const days = Math.min(14, Math.max(1, Number(url.searchParams.get("days")) || 7));
  const sql = getDb(env);
  const [uptime, sessions] = await Promise.all([
    sql`SELECT started_at, ended_at, peak FROM server_uptime WHERE ended_at > now() - make_interval(days => ${days}) ORDER BY started_at`,
    sql`SELECT s.xuid, p.gamertag, s.started_at, s.ended_at FROM player_sessions s JOIN players p ON p.xuid = s.xuid
         WHERE s.ended_at > now() - make_interval(days => ${days}) ORDER BY s.started_at LIMIT 5000`,
  ]);
  const players = new Map();
  for (const s of sessions) {
    if (!players.has(s.xuid)) players.set(s.xuid, { name: s.gamertag, sessions: [], total: 0 });
    const p = players.get(s.xuid);
    const a = new Date(s.started_at).getTime(), b = Math.max(a + 60e3, new Date(s.ended_at).getTime());
    p.sessions.push([a, b]);
    p.total += b - a;
  }
  return json({
    ok: true, now: Date.now(), from: Date.now() - days * 864e5,
    uptime: uptime.map((u) => [new Date(u.started_at).getTime(), Math.max(new Date(u.started_at).getTime() + 60e3, new Date(u.ended_at).getTime()), u.peak]),
    // Who played when is for signed-in members only; others get the same bars without names.
    signedIn,
    players: [...players.values()].sort((x, y) => y.total - x.total).slice(0, 40).map((p, i) => (signedIn ? p : { ...p, name: `Player ${i + 1}` })),
  }, 200, { "Cache-Control": "private, no-store" });
}

// Achievements with a number to count up to: the stat they count and the target ("h" = hours, "$" = money).
// (One-off achievements like "Die for the first time" have no bar.) The achievement ids come from the plugin's list.
const ACH_GOALS = {
  play_1h: ["hours", 1, "h"], play_10h: ["hours", 10, "h"], play_100h: ["hours", 100, "h"], play_500h: ["hours", 500, "h"],
  mine_1k: ["mined", 1000], mine_10k: ["mined", 10000], mine_100k: ["mined", 100000],
  build_1k: ["placed", 1000], build_10k: ["placed", 10000], build_100k: ["placed", 100000],
  hunt_100: ["kills", 100], hunt_1k: ["kills", 1000], hunt_10k: ["kills", 10000],
  deaths_100: ["deaths", 100],
  streak_7: ["bestStreak", 7], streak_30: ["bestStreak", 30], streak_100: ["bestStreak", 100],
  quests_10: ["quests", 10], quests_100: ["quests", 100], quests_500: ["quests", 500],
  rich_1k: ["money", 1000, "$"], rich_10k: ["money", 10000, "$"], rich_100k: ["money", 100000, "$"], rich_1m: ["money", 1000000, "$"],
  bw_wins_10: ["bwWins", 10], bw_beds_10: ["bwBeds", 10], bw_finals_25: ["bwFinals", 25],
  pvp_wins_25: ["pvpWins", 25], pvp_streak_10: ["pvpStreak", 10], pvp_galaxy: ["pvpRating", 1700],
  raid_wins_10: ["raidWins", 10], dungeon_10: ["dungeons", 10],
};

// The numbers behind those goals, from a players row (+ the raid and dungeon totals).
function goalValues(p, raids, dungeons) {
  const n = (v) => Number(v || 0);
  return {
    hours: n(p.playtime_s) / 3600, mined: n(p.mined), placed: n(p.placed), kills: n(p.kills), deaths: n(p.deaths),
    quests: n(p.quests_done), bestStreak: n(p.best_streak), money: n(p.balance_cents) / 100,
    bwWins: n(p.bw_wins), bwBeds: n(p.bw_beds), bwFinals: n(p.bw_finals),
    pvpWins: n(p.pvp_wins), pvpStreak: n(p.pvp_best_streak),
    pvpRating: n(p.pvp_wins) + n(p.pvp_losses) > 0 ? n(p.pvp_rating) : 0,   // no rating until they've played ranked
    raidWins: n(raids?.wins), dungeons: n(dungeons?.clears),
  };
}

// { achievementId: { value, target, unit } } for every achievement that has a goal (value never goes past the target).
function goalProgress(values) {
  const out = {};
  for (const [id, [stat, target, unit]] of Object.entries(ACH_GOALS)) {
    const v = Math.min(target, Math.max(0, values[stat] || 0));
    out[id] = { value: unit === "h" ? Math.round(v * 10) / 10 : Math.floor(v), target, unit: unit || "" };
  }
  return out;
}

export async function recordAchievementDefs(env, list) {
  const defs = (Array.isArray(list) ? list : []).slice(0, 200).map((a) => ({
    id: String(a.id || "").slice(0, 40), name: String(a.name || "").slice(0, 60), desc: String(a.desc || "").slice(0, 120), emoji: String(a.emoji || "").slice(0, 8),
  })).filter((a) => a.id);
  if (!defs.length) return;
  const sql = getDb(env);
  await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('achievements', ${JSON.stringify(defs)}::jsonb, 'server')
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'server'`;
}

export async function achievementDefs(sql) {
  const rows = await sql`SELECT value FROM economy_config WHERE key = 'achievements'`;
  return rows[0]?.value || [];
}

// ---------- public ----------
export async function leaderboards(request, env, ctx, url) {
  const signedIn = Boolean(await getUser(request, env));
  const key = url.searchParams.get("board") || "money";
  const board = BOARDS[key];
  if (!board) throw new HttpError(400, "Unknown leaderboard.");
  const sql = getDb(env);
  const rows = await sql.query(
    `SELECT gamertag, ${board.col} AS value, (online_at > now() - interval '${ONLINE_SECONDS} seconds') AS online FROM players
      WHERE ${board.col} IS NOT NULL AND ${board.col} > 0
      ORDER BY ${board.col} DESC, gamertag LIMIT 50`);
  const [totals] = await sql`
    SELECT count(*) FILTER (WHERE balance_cents IS NOT NULL)::int AS players, coalesce(sum(balance_cents), 0)::text AS money,
           coalesce(sum(playtime_s), 0)::text AS playtime, coalesce(sum(mined), 0)::text AS mined,
           count(*) FILTER (WHERE online_at > now() - interval '150 seconds')::int AS online
      FROM players`;
  return json({
    ok: true, board: key, title: board.title,
    signedIn,
    boards: Object.entries(BOARDS).map(([k, b]) => ({ key: k, title: b.title })),
    players: signedIn ? rows.map((r) => ({ name: r.gamertag, value: Number(r.value), online: Boolean(r.online) })) : [],
    totals: { players: totals.players, money: Number(totals.money), playtime: Number(totals.playtime), mined: Number(totals.mined), online: totals.online },
  }, 200, { "Cache-Control": "private, no-store" });
}

export async function profile(request, env, ctx, url, params) {
  const me = await requireUser(request, env);  // profiles are for signed-in members
  const name = String(params.name || "").trim().replace(/^\./, "").toLowerCase().slice(0, 32);
  if (!name) throw new HttpError(404, "No player with that name.");
  const sql = getDb(env);
  const bot = await botProfile(env, sql, name);
  if (bot) return json({ ok: true, player: bot }, 200, { "Cache-Control": "private, no-store" });
  const rows = await sql`
    SELECT p.xuid, p.gamertag, p.first_seen, p.last_seen, p.balance_cents, p.is_op, p.playtime_s, p.mined, p.placed, p.kills, p.deaths,
           p.quests_done, p.streak, p.best_streak, p.achievements, p.online_at, p.extra_plots, p.head_at, p.gamerpic_at,
           p.freezes, p.streak_log, p.last_daily,
           p.pic_source, (p.head IS NOT NULL) AS has_head, (p.custom_pic IS NOT NULL) AS has_custom,
           (p.online_at > now() - interval '150 seconds') AS online,
           rk.name AS rank_name, rk.prefix AS rank_prefix, rk.color AS rank_color, rk.icon AS rank_icon, rk.gradient AS rank_gradient,
           rk.position AS rank_position, rk.priority AS rank_priority, p.bw_games, p.bw_wins, p.bw_kills, p.bw_finals, p.bw_beds, p.contest_wins,
           p.pvp_kills, p.pvp_deaths, p.pvp_wins, p.pvp_losses, p.pvp_best_streak, p.pvp_rating, p.pvp_events, p.pvp_ratings,
           s.plan, s.expires_at, u.id AS user_id, u.username AS user_name, u.platform AS user_platform
      FROM players p
      LEFT JOIN player_top_rank pr ON pr.xuid = p.xuid LEFT JOIN ranks rk ON rk.id = pr.rank_id
      LEFT JOIN subscriptions s ON s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now())
      LEFT JOIN users u ON u.mc_uuid = p.uuid
     WHERE lower(p.gamertag) = ${name}
     ORDER BY p.last_seen DESC LIMIT 1`;
  if (!rows.length) throw new HttpError(404, "No player with that name has joined GalaxySMP yet.");
  const p = rows[0];
  const defs = await achievementDefs(sql);
  const have = new Set(p.achievements || []);
  const raidStats = await import("./raids.js").then((m) => m.profileStats(sql, p.xuid)).catch(() => null);
  const dungeonStats = await import("./dungeons.js").then((m) => m.profileStats(sql, p.xuid)).catch(() => null);
  const progress = goalProgress(goalValues(p, raidStats, dungeonStats));
  const rankAt = async (col, value) => {
    if (!value) return null;
    const [r] = await sql.query(`SELECT count(*)::int + 1 AS pos FROM players WHERE ${col} > $1`, [value]);
    return r.pos;
  };
  return json({
    ok: true,
    player: {
      name: p.gamertag, online: Boolean(p.online), lastOnline: p.online_at || p.last_seen, firstSeen: p.first_seen,
      head: headUrlFor(p),
      // the rank shown everywhere else (a paid plan's tag when it's the more important one)
      rank: displayRank(rankOf(p), p.plan, await loadPlanPriority(sql), PLANS),
      plan: p.plan || "free", linked: Boolean(p.user_id), staff: Boolean(p.is_op),
      money: p.balance_cents == null ? null : Number(p.balance_cents),
      contestWins: Number(p.contest_wins || 0),
      friend: p.user_id ? await (await import("./friends.js")).friendState(sql, me.id, p.user_id) : null,
      userId: p.user_id ? Number(p.user_id) : null,
      bedwars: { games: Number(p.bw_games || 0), wins: Number(p.bw_wins || 0), kills: Number(p.bw_kills || 0), finals: Number(p.bw_finals || 0), beds: Number(p.bw_beds || 0) },
      pvp: { kills: Number(p.pvp_kills || 0), deaths: Number(p.pvp_deaths || 0), wins: Number(p.pvp_wins || 0), losses: Number(p.pvp_losses || 0),
             bestStreak: Number(p.pvp_best_streak || 0), rating: Number(p.pvp_rating || 0), events: Number(p.pvp_events || 0), ratings: p.pvp_ratings || {} },
      // boss raids and co-op dungeons (a failed lookup never breaks the profile)
      raids: raidStats,
      dungeons: dungeonStats,
      stats: { playtime: Number(p.playtime_s), mined: Number(p.mined), placed: Number(p.placed), kills: Number(p.kills), deaths: Number(p.deaths),
               quests: p.quests_done, streak: p.streak, bestStreak: p.best_streak },
      streakInfo: { freezes: Number(p.freezes || 0), log: p.streak_log || {}, lastDaily: p.last_daily ? new Date(p.last_daily).toISOString().slice(0, 10) : null },
      positions: {
        money: await rankAt("balance_cents", Number(p.balance_cents)), playtime: await rankAt("playtime_s", Number(p.playtime_s)),
        mined: await rankAt("mined", Number(p.mined)),
      },
      achievements: await (async () => {
        // rarity: the share of players who have each achievement
        const counts = new Map((await sql`SELECT a AS id, count(*)::int AS n FROM players, unnest(achievements) a GROUP BY a`).map((r) => [r.id, r.n]));
        const [{ total }] = await sql`SELECT count(*)::int AS total FROM players WHERE cardinality(achievements) > 0`;
        return defs.map((a) => ({ ...a, unlocked: have.has(a.id), pct: total ? Math.max(1, Math.round(((counts.get(a.id) || 0) / total) * 100)) : null,
          progress: !have.has(a.id) && progress[a.id] ? progress[a.id] : null }));
      })(),
      // the viewer's own Minecraft name and achievements (for the achievements guide and Compare)
      viewer: await (async () => {
        const [v] = await sql`SELECT p.xuid, p.gamertag, p.achievements, p.playtime_s, p.mined, p.placed, p.kills, p.deaths, p.quests_done, p.best_streak, p.balance_cents,
                                     p.bw_wins, p.bw_beds, p.bw_finals, p.pvp_wins, p.pvp_losses, p.pvp_best_streak, p.pvp_rating
                                FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${me.id}`;
        if (!v) return null;
        // how far along the viewer is on each achievement they don't have yet (for the achievements guide)
        const vr = await import("./raids.js").then((m) => m.profileStats(sql, v.xuid)).catch(() => null);
        const vd = await import("./dungeons.js").then((m) => m.profileStats(sql, v.xuid)).catch(() => null);
        return { name: v.gamertag, achievements: v.achievements || [], progress: goalProgress(goalValues(v, vr, vd)) };
      })(),
      // the owner can pick this player's picture: Xbox picture or player head (their own Pro+ picture comes first)
      ...(me.owner ? { picture: { xuid: p.xuid, source: p.pic_source || "auto", hasHead: Boolean(p.has_head), custom: p.pic_source === "custom" && Boolean(p.has_custom) } } : {}),
      badges: p.user_id ? (await badgesFor(env, sql, [{ id: p.user_id, username: p.user_name, platform: p.user_platform }])).get(Number(p.user_id)) : [],
      // where they work (public companies only) and their job history; a failed lookup never breaks the profile
      work: await import("./bizteam.js").then((m) => m.workFor(sql, p.xuid)).catch(() => null),
      // public companies they founded (shown first in Work)
      owns: await import("./postoffice.js").then(async (m) => (await m.companiesOf(sql, p.xuid)).filter((c) => c.title === "Founder")).catch(() => []),
    },
  }, 200, { "Cache-Control": "private, no-store" });
}

// GalaxySMP's own player page: the official (bot) account has no Minecraft stats, so it shows what it does instead.
async function botProfile(env, sql, name) {
  const [u] = await sql`SELECT id, username, platform, bio, created_at FROM users WHERE is_bot AND username_lower = ${name} LIMIT 1`;
  if (!u) return null;
  const [c] = await sql`
    SELECT count(*)::int AS posts,
           count(*) FILTER (WHERE kind = 'qotd')::int AS questions,
           count(*) FILTER (WHERE kind = 'welcome')::int AS welcomes,
           count(*) FILTER (WHERE kind = 'levelup')::int AS levelups,
           count(*) FILTER (WHERE kind = 'bot')::int AS answers,
           (SELECT count(*)::int FROM message_waves w JOIN messages wm ON wm.id = w.message_id WHERE wm.user_id = ${u.id}) AS waves,
           (SELECT count(*)::int FROM messages t JOIN messages q ON q.id = t.thread_root WHERE q.user_id = ${u.id} AND q.kind = 'qotd' AND t.deleted_at IS NULL) AS answers_to_questions
      FROM messages WHERE user_id = ${u.id} AND deleted_at IS NULL`;
  const [q] = await sql`SELECT m.id, m.content, m.created_at FROM messages m WHERE m.user_id = ${u.id} AND m.kind = 'qotd' AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1`;
  return {
    bot: true, name: u.username, userId: Number(u.id), head: "/favicon.png", online: true, joined: u.created_at, bio: u.bio || "",
    xbox: "GalaxyPRO#9842",
    stats: { posts: c.posts, questions: c.questions, welcomes: c.welcomes, waves: c.waves, levelups: c.levelups, answers: c.answers, qotdAnswers: c.answers_to_questions },
    todaysQuestion: q ? { id: Number(q.id), text: String(q.content).replace(/^\*\*Question of the Day\*\*\n/, ""), at: q.created_at } : null,
    badges: (await badgesFor(env, sql, [{ id: u.id, username: u.username, platform: u.platform }])).get(Number(u.id)) || [],
  };
}

export async function searchPlayers(request, env, ctx, url) {
  await requireUser(request, env);  // profiles are for signed-in members
  const q = String(url.searchParams.get("q") || "").trim().replace(/^\./, "").toLowerCase().slice(0, 32);
  if (q.length < 2) return json({ ok: true, players: [] });
  const sql = getDb(env);
  const like = q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const rows = await sql`SELECT gamertag, (online_at > now() - interval '150 seconds') AS online FROM players
                          WHERE lower(gamertag) LIKE ${like} ORDER BY last_seen DESC LIMIT 10`;
  const list = rows.map((r) => ({ name: r.gamertag, online: Boolean(r.online) }));
  if ("galaxysmp".startsWith(q)) list.unshift({ name: "GalaxySMP", online: true, bot: true });  // the official account
  return json({ ok: true, players: list.slice(0, 10) });
}

// GET /api/players/:name/social (signed-in members): name, bio, likes, color, for the full profile page
export async function socialProfile(request, env, ctx, url, params) {
  const viewer = await requireUser(request, env);
  const name = String(params.name || "").trim().replace(/^\./, "").toLowerCase().slice(0, 32);
  const sql = getDb(env);
  const [u] = await sql`
    SELECT u.id, u.username, u.created_at, u.real_name, u.real_name_hidden, u.bio, u.interests, u.profile_color, u.banner_at, (u.banner IS NOT NULL) AS has_banner,
           u.showcase, u.wishlist_hidden, u.look_title, u.look_frame
      FROM players p JOIN users u ON u.mc_uuid = p.uuid
     WHERE lower(p.gamertag) = ${name} AND NOT u.banned
     ORDER BY p.last_seen DESC LIMIT 1`;
  if (!u) return json({ ok: true, member: null });
  const me = Number(u.id) === Number(viewer.id);
  const staff = can(viewer, "see_real_names");
  return json({
    ok: true,
    member: {
      id: Number(u.id), username: u.username, since: u.created_at, isMe: me,
      realName: u.real_name && (!u.real_name_hidden || me || staff) ? u.real_name : null, realNameHidden: Boolean(u.real_name_hidden),
      bio: u.bio || null, interests: (u.interests || []).map((i) => INTEREST_NAME[i]).filter(Boolean), color: u.profile_color || null,
      banner: bannerUrl(u),
      showcase: await (await import("./showcase.js")).showcaseFor(sql, u.id, u.showcase),
      wishlist: u.wishlist_hidden && !me ? null : await (await import("./wishlist.js")).wishlistFor(sql, u.id),
      wishlistHidden: Boolean(u.wishlist_hidden),
      ...(await import("./looks.js")).looksOut(u),
    },
  }, 200, { "Cache-Control": "no-store" });
}

// ---------- Parkour (Leaderboards > Parkour) ----------
export async function parkourFromGame(env, msg) {
  const sql = getDb(env);
  const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f§]/g, "").trim().slice(0, n);
  if (msg.type === "parkour_courses") {
    const courses = (Array.isArray(msg.courses) ? msg.courses : []).slice(0, 100).map((c) => ({
      name: clean(c.name, 24), checkpoints: Math.max(0, Math.round(Number(c.checkpoints) || 0)), reward: Math.max(0, Math.round(Number(c.reward) || 0)) }))
      .filter((c) => c.name);
    const names = courses.map((c) => c.name);
    await sql.transaction([
      sql`DELETE FROM parkour_courses WHERE NOT (name = ANY(${names}::text[]))`,
      ...courses.map((c) => sql`INSERT INTO parkour_courses (name, checkpoints, reward) VALUES (${c.name}, ${c.checkpoints}, ${c.reward})
                                ON CONFLICT (name) DO UPDATE SET checkpoints = EXCLUDED.checkpoints, reward = EXCLUDED.reward, updated_at = now()`),
    ]);
    return;
  }
  const course = clean(msg.course, 24), name = clean(msg.name, 32), xuid = String(msg.xuid || "");
  const ms = Math.round(Number(msg.ms));
  if (!course || !name || !/^\d{1,20}$/.test(xuid) || !(ms > 0 && ms < 36e5)) return;
  await sql`INSERT INTO parkour_times (course, xuid, name, best_ms) VALUES (${course}, ${xuid}, ${name}, ${ms})
            ON CONFLICT (course, xuid) DO UPDATE SET best_ms = LEAST(parkour_times.best_ms, EXCLUDED.best_ms), name = EXCLUDED.name,
              finishes = parkour_times.finishes + 1, updated_at = now()`;
}

// GET /api/leaderboards/parkour : every course with its top 25 times (names only for signed-in members)
export async function parkourBoards(request, env) {
  const signedIn = Boolean(await getUser(request, env));
  const sql = getDb(env);
  const courses = await sql`SELECT name, checkpoints, reward FROM parkour_courses ORDER BY name`;
  const times = courses.length ? await sql`
    SELECT course, name, best_ms, finishes FROM (
      SELECT *, row_number() OVER (PARTITION BY course ORDER BY best_ms, updated_at) AS n FROM parkour_times WHERE course = ANY(${courses.map((c) => c.name)}::text[])
    ) t WHERE n <= 25 ORDER BY course, best_ms` : [];
  return json({ ok: true, signedIn, courses: courses.map((c) => ({
    name: c.name, checkpoints: c.checkpoints, reward: Number(c.reward),
    top: times.filter((t) => t.course === c.name).map((t, i) => ({ name: signedIn ? t.name : `Player ${i + 1}`, ms: t.best_ms, finishes: t.finishes })),
  })) });
}

// ---------- Item collection book ----------
import ITEMS from "../lib/items.json";
const ITEM_NAMES = new Map(ITEMS.map((i) => [i.id, i.name]));

export async function collectionFromGame(env, msg) {
  const xuid = String(msg.xuid || "");
  const items = (Array.isArray(msg.items) ? msg.items : []).map((i) => String(i).slice(0, 80)).filter((i) => /^[a-z0-9_.:-]+$/.test(i)).slice(0, 200);
  if (!/^\d{1,20}$/.test(xuid) || !items.length) return;
  await getDb(env)`INSERT INTO player_items (xuid, item_id) SELECT ${xuid}, unnest(${items}::text[]) ON CONFLICT DO NOTHING`;
}

// GET /api/players/:name/collection : the items they've collected out of every item in the game
export async function playerCollection(request, env, ctx, url, params) {
  await requireUser(request, env);
  const rows = await getDb(env)`
    SELECT i.item_id, i.first_at FROM player_items i JOIN players p ON p.xuid = i.xuid
     WHERE lower(p.gamertag) = lower(${String(params.name).replace(/^\./, "").slice(0, 32)}) ORDER BY i.first_at DESC`;
  const have = rows.filter((r) => ITEM_NAMES.has(r.item_id));
  return json({ ok: true, total: ITEMS.length, count: have.length,
    items: have.map((r) => ({ id: r.item_id, name: ITEM_NAMES.get(r.item_id), at: r.first_at })),
    missing: ((got) => ITEMS.filter((i) => !got.has(i.id)).map((i) => i.name))(new Set(have.map((r) => r.item_id))) });
}

// ---------- My Pets (Dumplings, Blubs, Bunnies and Penguins tamed in game) ----------
const PET_KINDS = ["dumpling", "blub", "bunny", "penguin"];
export async function petsFromGame(env, msg) {
  const xuid = String(msg.xuid || "");
  if (!/^\d{1,20}$/.test(xuid)) return;
  const sql = getDb(env);
  const pets = (Array.isArray(msg.pets) ? msg.pets : []).slice(0, 60).filter((p) => PET_KINDS.includes(p?.kind) && /^[\w-]{1,40}$/.test(String(p?.id)));
  for (const p of pets) {
    const level = Math.max(1, Math.min(20, Math.floor(Number(p.level) || 1)));
    await sql`INSERT INTO game_pets (xuid, pet_id, kind, name, color, tamed_at, level)
              VALUES (${xuid}, ${String(p.id)}, ${p.kind}, ${String(p.name || "").slice(0, 24) || null}, ${String(p.color || "").slice(0, 16) || null},
                      ${p.tamed ? new Date(Number(p.tamed) * 1000).toISOString() : new Date().toISOString()}::timestamptz, ${level})
              ON CONFLICT (xuid, pet_id) DO UPDATE SET name = EXCLUDED.name, color = EXCLUDED.color, level = EXCLUDED.level, updated_at = now()`;
  }
  for (const id of (Array.isArray(msg.gone) ? msg.gone : []).slice(0, 60)) {
    await sql`DELETE FROM game_pets WHERE xuid = ${xuid} AND pet_id = ${String(id).slice(0, 40)}`;
  }
}

// GET /api/players/:name/pets
export async function playerPets(request, env, ctx, url, params) {
  await requireUser(request, env);
  const rows = await getDb(env)`
    SELECT g.kind, g.name, g.color, g.tamed_at, g.level FROM game_pets g JOIN players p ON p.xuid = g.xuid
     WHERE lower(p.gamertag) = lower(${String(params.name).replace(/^\./, "").slice(0, 32)}) ORDER BY g.tamed_at LIMIT 60`;
  return json({ ok: true, pets: rows.map((r) => ({ kind: r.kind, name: r.name || "", color: r.color || "", tamed: r.tamed_at, level: r.level || 1 })) });
}

// ---------- Loading screens collection ----------
export const LOADING_SCREENS = ["grass", "diamond", "gold", "emerald", "netherite", "amethyst", "lava", "ice", "galaxy", "ender", "rainbow",
  "rosh", "sukkot", "chanukah", "tubishvat", "purim", "pesach", "lagbaomer", "shavuot", "newyear", "spring", "summer", "autumn", "winter"];

// POST /api/me/loading-screens { screen } (sent by the loading animation; signed-out visitors are ignored)
export async function sawLoadingScreen(request, env) {
  const user = await getUser(request, env);
  if (!user) return json({ ok: true });
  const { readJson } = await import("../lib/http.js");
  const b = await readJson(request).catch(() => ({}));
  if (!LOADING_SCREENS.includes(b.screen)) return json({ ok: true });
  await getDb(env)`INSERT INTO user_loading_screens (user_id, screen) VALUES (${user.id}, ${b.screen}) ON CONFLICT DO NOTHING`;
  return json({ ok: true });
}

// GET /api/players/:name/loading-screens
export async function playerLoadingScreens(request, env, ctx, url, params) {
  await requireUser(request, env);
  const rows = await getDb(env)`
    SELECT s.screen, s.first_at FROM user_loading_screens s JOIN users u ON u.id = s.user_id
      LEFT JOIN players p ON p.uuid = u.mc_uuid
     WHERE lower(coalesce(p.gamertag, u.username)) = lower(${String(params.name).replace(/^\./, "").slice(0, 32)}) OR lower(u.username) = lower(${String(params.name).slice(0, 32)})`;
  return json({ ok: true, seen: Object.fromEntries(rows.map((r) => [r.screen, r.first_at])) });
}
