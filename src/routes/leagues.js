// Sports leagues: teams (the website's player teams, Community > Friends > Team) play a minigame in seasons.
//   * Staff make a league (name, game, how many teams, one or two meetings per pair, days per round, a prize).
//   * While sign-ups are open, a team's organizer or admins enter their team (or take it out). Staff start the season:
//     every team plays every other team (round robin), one round every few days.
//   * After a match, a captain (organizer or admin) of either team reports the score; a captain of the other team
//     confirms it (or disputes it, and staff decide). A report nobody disputes counts by itself after 48 hours.
//     Staff can set any score (a forfeit is just a score).
//   * Standings live inside each league only (3 points a win, 1 a draw): there's no server-wide leaderboard.
//   * When every match of the season is final, the top team is champion and the prize (from the server) is shared
//     by its members, paid in game. Staff can then open sign-ups for the next season (the same teams stay in).
// Lives in Community > #Events > Leagues; in game /league shows your team's leagues, standings and next match.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { notify } from "./notify.js";
import { checkSecret } from "./plugin.js";
import { isStaff, dollars, num, myPlayer, needPlayer, gamePlayer, filtered, optional, userIdsOf } from "./funcommon.js";

export const GAMES = { bedwars: "Bedwars", pvp: "PvP duels", spleef: "Spleef", race: "Races", parkour: "Parkour", build: "Build battle", other: "Other" };
const MAX_TEAMS = 16;
const CONFIRM_HOURS = 48;
const MAX_PRIZE = 10_000_000;   // $100,000
const URL = (id) => `/community#events/leagues${id ? `/${id}` : ""}`;

import { roundRobin, standings } from "../lib/funmath.js";
export { roundRobin, standings };

// ---------- people ----------
// The teams a player captains (organizer or admin): [{ id, name, tag }]
async function captainOf(sql, xuid) {
  if (!xuid) return [];
  return (await sql`SELECT t.id, t.name, t.tag FROM teams t JOIN team_members m ON m.team_id = t.id
                     WHERE m.xuid = ${xuid} AND (t.leader_xuid = ${xuid} OR m.role = 'admin')`).map((t) => ({ id: Number(t.id), name: t.name, tag: t.tag }));
}
async function teamOfPlayer(sql, xuid) {
  if (!xuid) return null;
  const [t] = await sql`SELECT t.id, t.name, t.tag FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.xuid = ${xuid}`;
  return t ? { id: Number(t.id), name: t.name, tag: t.tag } : null;
}
async function teamUserIds(sql, teamIds, captainsOnly = false) {
  const ids = teamIds.map(Number).filter(Boolean);
  if (!ids.length) return [];
  const rows = captainsOnly
    ? await sql`SELECT m.xuid FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.team_id = ANY(${ids}::bigint[]) AND (t.leader_xuid = m.xuid OR m.role = 'admin')`
    : await sql`SELECT m.xuid FROM team_members m WHERE m.team_id = ANY(${ids}::bigint[])`;
  return userIdsOf(sql, rows.map((r) => r.xuid));
}
async function staffIds(sql) {
  return (await sql`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.power >= 50 AND NOT u.banned AND NOT u.is_bot LIMIT 50`).map((r) => Number(r.id));
}

// ---------- reading ----------
async function leagueFull(sql, l) {
  const teams = (await sql`SELECT team_id AS id, team_name AS name, team_tag AS tag FROM league_teams WHERE league_id = ${l.id} AND season = ${l.season} ORDER BY joined_at`)
    .map((t) => ({ id: Number(t.id), name: t.name, tag: t.tag }));
  const matches = await sql`SELECT * FROM league_matches WHERE league_id = ${l.id} AND season = ${l.season} ORDER BY round, id`;
  const names = new Map(teams.map((t) => [t.id, t]));
  const table = standings(teams, matches);
  const seasons = await sql`SELECT season, champion_id, champion_name, ended_at FROM league_seasons WHERE league_id = ${l.id} ORDER BY season DESC LIMIT 20`;
  return {
    id: Number(l.id), name: l.name, game: l.game, gameName: GAMES[l.game] || "Game", about: l.about, season: l.season, status: l.status,
    maxTeams: l.max_teams, legs: l.legs, roundDays: l.round_days, prize: num(l.prize_cents), startedAt: l.started_at,
    teams, standings: table,
    matches: matches.map((m) => ({
      id: Number(m.id), round: m.round, dueAt: m.due_at, status: m.status, decidedBy: m.decided_by || "",
      home: names.get(Number(m.home_id)) || { id: Number(m.home_id), name: "Team", tag: "" }, away: names.get(Number(m.away_id)) || { id: Number(m.away_id), name: "Team", tag: "" },
      homeScore: m.home_score, awayScore: m.away_score, reportedBy: m.reported_by ? Number(m.reported_by) : null, reportedAt: m.reported_at,
    })),
    champions: seasons.map((s) => ({ season: s.season, name: s.champion_name, teamId: s.champion_id ? Number(s.champion_id) : null, at: s.ended_at })),
  };
}

// GET /api/leagues   (every open league with its table; closed ones only for staff)
export async function list(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const staff = isStaff(user);
  const rows = await sql`SELECT * FROM leagues WHERE status <> 'closed' OR ${staff}::boolean ORDER BY (status = 'closed'), (status = 'done'), id DESC LIMIT 40`;
  const leagues = [];
  for (const l of rows) leagues.push(await leagueFull(sql, l));
  return json({ ok: true, games: GAMES, me: { linked: Boolean(me), staff, team: await teamOfPlayer(sql, me?.xuid), captainOf: await captainOf(sql, me?.xuid) }, leagues, limits: { teams: MAX_TEAMS, prize: MAX_PRIZE } },
    200, { "Cache-Control": "no-store" });
}

// ---------- the season ----------
async function startSeason(env, sql, l) {
  const teams = await sql`SELECT team_id FROM league_teams WHERE league_id = ${l.id} AND season = ${l.season} ORDER BY random()`;
  if (teams.length < 2) throw new HttpError(409, "At least 2 teams need to sign up first.");
  const plan = roundRobin(teams.map((t) => Number(t.team_id)), l.legs);
  const start = Date.now();
  for (const m of plan) {
    const due = new Date(start + m.round * l.round_days * 86400e3).toISOString();
    await sql`INSERT INTO league_matches (league_id, season, round, home_id, away_id, due_at) VALUES (${l.id}, ${l.season}, ${m.round}, ${m.home}, ${m.away}, ${due})`;
  }
  await sql`UPDATE leagues SET status = 'running', started_at = now() WHERE id = ${l.id}`;
  const ids = await teamUserIds(sql, teams.map((t) => t.team_id));
  if (ids.length) await notify(env, ids, "leagues", { title: `${l.name}: season ${l.season} has started`, body: `${plan.length} matches, one round every ${l.round_days} days. See your schedule.`, url: URL(l.id), tag: `league-${l.id}` }).catch(() => {});
  return plan.length;
}

// Ends the season once every match is final: champion, prize, history.
async function maybeFinish(env, sql, leagueId) {
  const [l] = await sql`SELECT * FROM leagues WHERE id = ${leagueId} AND status = 'running'`;
  if (!l) return false;
  const [{ open }] = await sql`SELECT count(*)::int AS open FROM league_matches WHERE league_id = ${l.id} AND season = ${l.season} AND status <> 'final'`;
  if (open) return false;
  const full = await leagueFull(sql, l);
  const top = full.standings[0];
  const [ok] = await sql`UPDATE leagues SET status = 'done' WHERE id = ${l.id} AND status = 'running' RETURNING id`;
  if (!ok) return false;
  await sql`INSERT INTO league_seasons (league_id, season, champion_id, champion_name, standings) VALUES (${l.id}, ${l.season}, ${top?.id || null}, ${top?.name || null}, ${JSON.stringify(full.standings)}::jsonb)
            ON CONFLICT (league_id, season) DO NOTHING`;
  if (top && num(l.prize_cents) > 0) {
    const members = await sql`SELECT m.xuid, p.gamertag FROM team_members m JOIN players p ON p.xuid = m.xuid WHERE m.team_id = ${top.id}`;
    const each = Math.floor(num(l.prize_cents) / Math.max(1, members.length));
    if (each > 0) {
      for (const m of members) await sql`INSERT INTO game_rewards (xuid, name, cents, reason) VALUES (${m.xuid}, ${m.gamertag}, ${each}::bigint, ${`${l.name} champions (season ${l.season})`})`;
      const { sendRewards } = await import("./rewards.js");
      await sendRewards(env, sql).catch(() => {});
    }
  }
  if (top) {
    const { postTimeline } = await import("./feed.js");
    await postTimeline(sql, { kind: "league", name: top.name, title: `won ${l.name} (season ${l.season})`, detail: num(l.prize_cents) ? `They share the ${dollars(num(l.prize_cents))} prize.` : "", icon: "trophy", dedupe: `league:${l.id}:${l.season}` });
  }
  const ids = await teamUserIds(sql, full.teams.map((t) => t.id));
  if (ids.length && top) await notify(env, ids, "leagues", { title: `${l.name}: ${top.name} are the champions!`, body: `Season ${l.season} is over.${num(l.prize_cents) && top ? ` The ${dollars(num(l.prize_cents))} prize is shared by the team.` : ""}`, url: URL(l.id), tag: `league-${l.id}` }).catch(() => {});
  return true;
}

// Reports that nobody disputed count after 48 hours. Every 5 minutes.
export async function tick(env) {
  const sql = getDb(env);
  const done = await sql`UPDATE league_matches SET status = 'final', decided_by = 'confirmed (no reply in 48 hours)'
                          WHERE status = 'reported' AND reported_at < now() - ${`${CONFIRM_HOURS} hours`}::interval RETURNING league_id`;
  for (const id of new Set(done.map((r) => Number(r.league_id)))) await maybeFinish(env, sql, id);
}

// A captain reports or answers a result (website or game). Returns a message.
async function report(env, sql, who, b, staff) {
  const [m] = await sql`SELECT m.*, l.name AS league_name, l.status AS league_status, l.season AS league_season FROM league_matches m JOIN leagues l ON l.id = m.league_id WHERE m.id = ${Math.floor(Number(b.match) || 0)}`;
  if (!m || m.season !== m.league_season || m.league_status !== "running") throw new HttpError(404, "That match isn't being played.");
  const mine = (await captainOf(sql, who.xuid)).map((t) => t.id).filter((id) => id === Number(m.home_id) || id === Number(m.away_id));
  const action = String(b.action);
  const score = (v) => { const n = Math.round(Number(v)); if (!(n >= 0 && n <= 999)) throw new HttpError(400, "Scores are whole numbers from 0 to 999."); return n; };
  if (action === "set") {
    if (!staff) throw new HttpError(403, "Only staff can set a result.");
    await sql`UPDATE league_matches SET home_score = ${score(b.home)}, away_score = ${score(b.away)}, status = 'final', decided_by = 'staff', reported_at = now() WHERE id = ${m.id}`;
    await maybeFinish(env, sql, Number(m.league_id));
    return "Result saved.";
  }
  if (!mine.length) throw new HttpError(403, "Only a captain (the organizer or an admin) of one of the two teams can do that.");
  const other = mine[0] === Number(m.home_id) ? Number(m.away_id) : Number(m.home_id);
  if (action === "report") {
    if (m.status === "final") throw new HttpError(409, "That result is already final.");
    const hs = score(b.home), as = score(b.away);
    await sql`UPDATE league_matches SET home_score = ${hs}, away_score = ${as}, status = 'reported', reported_by = ${mine[0]}, reported_at = now(), decided_by = '' WHERE id = ${m.id}`;
    const ids = await teamUserIds(sql, [other], true);
    if (ids.length) await notify(env, ids, "leagues", { title: `${m.league_name}: confirm a result`, body: `Your opponent reported ${hs}-${as}. Confirm it or dispute it within ${CONFIRM_HOURS} hours.`, url: URL(Number(m.league_id)), tag: `lmatch-${m.id}` }).catch(() => {});
    return `Reported ${hs}-${as}. The other team confirms it (or it counts by itself in ${CONFIRM_HOURS} hours).`;
  }
  if (action === "confirm" || action === "dispute") {
    if (m.status !== "reported") throw new HttpError(409, "There's no result waiting for an answer.");
    if (Number(m.reported_by) === mine[0] && mine.length === 1) throw new HttpError(403, "The other team confirms your report.");
    if (action === "confirm") {
      await sql`UPDATE league_matches SET status = 'final', decided_by = 'both teams' WHERE id = ${m.id} AND status = 'reported'`;
      await maybeFinish(env, sql, Number(m.league_id));
      return "Result confirmed.";
    }
    await sql`UPDATE league_matches SET status = 'scheduled', decided_by = 'disputed' WHERE id = ${m.id}`;
    const ids = [...await teamUserIds(sql, [Number(m.reported_by)], true), ...await staffIds(sql)];
    if (ids.length) await notify(env, ids, "leagues", { title: `${m.league_name}: a result was disputed`, body: "Report the right score again, or staff will set it.", url: URL(Number(m.league_id)), tag: `lmatch-${m.id}` }).catch(() => {});
    return "Disputed. Report the right score, or ask staff to set it.";
  }
  throw new HttpError(400, "Unknown action.");
}

// POST /api/leagues { action, id?, ... }
//   staff: create | edit (name, game, about, maxTeams, legs, roundDays, prize in cents), start, next (next season), close, reopen, kick (team), set (match, home, away)
//   captains: join | leave (team), report (match, home, away), confirm | dispute (match)
export async function act(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "AUTH_LIMITER", `leagues:${user.id}`);
  const sql = getDb(env);
  const b = await readJson(request);
  const staff = isStaff(user);
  const action = String(b.action || "");
  const needStaff = () => { if (!staff) throw new HttpError(403, "Only staff can run leagues."); };
  const [l] = b.id ? await sql`SELECT * FROM leagues WHERE id = ${Math.floor(Number(b.id) || 0)}` : [];
  const needLeague = () => { if (!l) throw new HttpError(404, "That league doesn't exist."); };
  const cleanLeague = async () => {
    const name = (await filtered(sql, String(b.name ?? l?.name ?? "").replace(/\s+/g, " ").trim(), 50, "league's name"));
    if (name.length < 3) throw new HttpError(400, "Give the league a name (at least 3 characters).");
    const game = GAMES[b.game] ? b.game : (l?.game || "bedwars");
    const about = await optional(sql, b.about ?? l?.about, 600, "description");
    const maxTeams = Math.round(Number(b.maxTeams ?? l?.max_teams ?? 8));
    if (!(maxTeams >= 2 && maxTeams <= MAX_TEAMS)) throw new HttpError(400, `A league has 2 to ${MAX_TEAMS} teams.`);
    const legs = Number(b.legs ?? l?.legs) === 2 ? 2 : 1;
    const roundDays = Math.round(Number(b.roundDays ?? l?.round_days ?? 7));
    if (!(roundDays >= 1 && roundDays <= 14)) throw new HttpError(400, "A round lasts 1 to 14 days.");
    const prize = Math.round(Number(b.prize ?? l?.prize_cents ?? 0));
    if (!(prize >= 0 && prize <= MAX_PRIZE)) throw new HttpError(400, `The prize can be up to ${dollars(MAX_PRIZE)}.`);
    return { name, game, about, maxTeams, legs, roundDays, prize };
  };

  if (action === "create") {
    needStaff();
    const v = await cleanLeague();
    const [row] = await sql`INSERT INTO leagues (name, game, about, max_teams, legs, round_days, prize_cents, created_by)
                             VALUES (${v.name}, ${v.game}, ${v.about}, ${v.maxTeams}, ${v.legs}, ${v.roundDays}, ${v.prize}::bigint, ${user.id}) RETURNING id`;
    if (b.notify) await notify(env, "all", "leagues", { title: `New league: ${v.name}`, body: `${GAMES[v.game]} for teams. Team organizers can sign up now.`, url: URL(row.id), tag: `league-${row.id}` }).catch(() => {});
    return json({ ok: true, id: Number(row.id), message: `${v.name} is open for sign-ups.` });
  }
  if (action === "edit") {
    needStaff(); needLeague();
    const v = await cleanLeague();
    if (l.status === "running" && (v.legs !== l.legs || v.roundDays !== l.round_days)) throw new HttpError(409, "The season is running: rounds and meetings can change next season.");
    await sql`UPDATE leagues SET name = ${v.name}, game = ${v.game}, about = ${v.about}, max_teams = ${v.maxTeams}, legs = ${v.legs}, round_days = ${v.roundDays}, prize_cents = ${v.prize}::bigint WHERE id = ${l.id}`;
    return json({ ok: true, message: "Saved." });
  }
  if (action === "start") {
    needStaff(); needLeague();
    if (l.status !== "signup") throw new HttpError(409, "Sign-ups aren't open.");
    const n = await startSeason(env, sql, l);
    return json({ ok: true, message: `Season ${l.season} started: ${n} matches.` });
  }
  if (action === "next") {
    needStaff(); needLeague();
    if (l.status !== "done") throw new HttpError(409, "Finish this season first.");
    await sql`UPDATE leagues SET season = season + 1, status = 'signup', started_at = NULL WHERE id = ${l.id}`;
    await sql`INSERT INTO league_teams (league_id, season, team_id, team_name, team_tag)
              SELECT lt.league_id, ${l.season + 1}, lt.team_id, t.name, t.tag FROM league_teams lt JOIN teams t ON t.id = lt.team_id
               WHERE lt.league_id = ${l.id} AND lt.season = ${l.season} ON CONFLICT DO NOTHING`;
    return json({ ok: true, message: `Sign-ups for season ${l.season + 1} are open. Last season's teams are already in.` });
  }
  if (action === "close" || action === "reopen") {
    needStaff(); needLeague();
    if (action === "close") {
      await sql`UPDATE leagues SET status = 'closed' WHERE id = ${l.id}`;
      return json({ ok: true, message: `${l.name} is closed. Only staff see it now.` });
    }
    await sql`UPDATE leagues SET status = CASE WHEN started_at IS NULL THEN 'signup' WHEN EXISTS (SELECT 1 FROM league_seasons s WHERE s.league_id = ${l.id} AND s.season = ${l.season}) THEN 'done' ELSE 'running' END WHERE id = ${l.id}`;
    return json({ ok: true, message: `${l.name} is open again.` });
  }
  if (action === "kick") {
    needStaff(); needLeague();
    if (l.status !== "signup") throw new HttpError(409, "Teams can only be taken out while sign-ups are open.");
    await sql`DELETE FROM league_teams WHERE league_id = ${l.id} AND season = ${l.season} AND team_id = ${Math.floor(Number(b.team) || 0)}`;
    return json({ ok: true, message: "Team taken out." });
  }
  if (action === "set") return json({ ok: true, message: await report(env, sql, { xuid: "" }, b, staff) });

  const me = await needPlayer(sql, user, "so we know which team is yours");
  if (["report", "confirm", "dispute"].includes(action)) return json({ ok: true, message: await report(env, sql, me, b, staff) });
  if (action === "join" || action === "leave") {
    needLeague();
    const teams = await captainOf(sql, me.xuid);
    const t = teams.find((x) => x.id === Math.floor(Number(b.team) || 0)) || teams[0];
    if (!t) throw new HttpError(403, "Only a team's organizer or admins can sign it up. Make a team in Community > Friends > Team.");
    if (l.status !== "signup") throw new HttpError(409, "Sign-ups for this season are closed.");
    if (action === "leave") {
      await sql`DELETE FROM league_teams WHERE league_id = ${l.id} AND season = ${l.season} AND team_id = ${t.id}`;
      return json({ ok: true, message: `${t.name} left ${l.name}.` });
    }
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM league_teams WHERE league_id = ${l.id} AND season = ${l.season}`;
    if (n >= l.max_teams) throw new HttpError(409, "This league is full.");
    await sql`INSERT INTO league_teams (league_id, season, team_id, team_name, team_tag) VALUES (${l.id}, ${l.season}, ${t.id}, ${t.name}, ${t.tag}) ON CONFLICT DO NOTHING`;
    return json({ ok: true, message: `${t.name} is in ${l.name}, season ${l.season}. Matches are made when staff start the season.` });
  }
  throw new HttpError(400, "Unknown action.");
}

// ---------- the game (/league) ----------
// POST /api/plugin/leagues { action: "mine" | "report" | "confirm" | "dispute", xuid, match, home, away }
export async function plugin(request, env) {
  await checkSecret(request, env);
  const sql = getDb(env);
  const b = await readJson(request);
  const who = await gamePlayer(sql, b);
  if (["report", "confirm", "dispute"].includes(b.action)) return json({ ok: true, message: await report(env, sql, who, b, false) });
  const team = await teamOfPlayer(sql, who.xuid);
  if (!team) return json({ ok: true, team: null, leagues: [] });
  const captain = (await captainOf(sql, who.xuid)).some((t) => t.id === team.id);
  const rows = await sql`SELECT l.* FROM leagues l WHERE l.status IN ('signup', 'running', 'done')
                           AND EXISTS (SELECT 1 FROM league_teams lt WHERE lt.league_id = l.id AND lt.season = l.season AND lt.team_id = ${team.id}) ORDER BY l.id DESC LIMIT 6`;
  const leagues = [];
  for (const l of rows) {
    const f = await leagueFull(sql, l);
    const mine = f.matches.filter((m) => m.home.id === team.id || m.away.id === team.id);
    leagues.push({ id: f.id, name: f.name, game: f.gameName, season: f.season, status: f.status, prize: f.prize,
      standings: f.standings.slice(0, 16).map((r) => ({ place: r.place, name: r.name, tag: r.tag, played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, points: r.points, mine: r.id === team.id })),
      matches: mine.filter((m) => m.status !== "final").slice(0, 6).map((m) => ({ id: m.id, round: m.round, due: Math.floor(new Date(m.dueAt).getTime() / 1000), home: m.home.name, away: m.away.name,
        homeScore: m.homeScore, awayScore: m.awayScore, status: m.status, reportedByUs: m.reportedBy === team.id })),
      champion: f.status === "done" ? f.champions[0]?.name || null : null });
  }
  return json({ ok: true, team, captain, leagues });
}
