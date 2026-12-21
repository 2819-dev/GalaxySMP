// Player towns: a town has a mayor, citizens and government officials, shared plots in game and its own chat.
// Everyone can browse the towns and read their chats in Community > #Town Chat; only the town's citizens,
// officials and mayor can post there (the mayor marks people as citizens or officials). Mayors are elected by
// the town: an election has a few days for candidates, then a few days of voting. It starts when the mayor calls it,
// when a third of the town asks for one, when the mayor's 30-day term ends, or when the mayor leaves.
// A player is in at most one town. In game: /town (info and the town chat) and shared town plots (plots.py, towns.py).
// Town government: a treasury (citizens put money in from their bank checking; it only pays for upgrades and utilities),
// upgrades (levels 1-5 with perks), utilities (power and water for the town's shared plots, billed daily from the
// treasury; unpaid bills cut them off in game) and building permits (need both the mayor and staff, "the government").
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { checkMessage, compileWordList } from "../lib/filter.js";
import { headUrlFor } from "./heads.js";
import { notify } from "./notify.js";
import { toPlugin } from "./economy.js";

// Levels: cost to reach the level (paid from the treasury), how many people fit, the perks and the utility discount.
export const LEVELS = [
  { level: 1, cost: 0, people: 20, discount: 0, perks: ["Town chat, shared plots and elections"] },
  { level: 2, cost: 500000, people: 35, discount: 0, perks: ["Town warp: the mayor sets it with /town setwarp, everyone uses /town warp"] },
  { level: 3, cost: 1500000, people: 60, discount: 10, perks: ["10% off utility bills"] },
  { level: 4, cost: 4000000, people: 100, discount: 20, perks: ["Town announcements: /town announce shows on every citizen's screen", "20% off utility bills"] },
  { level: 5, cost: 10000000, people: 150, discount: 30, perks: ["Capital: a Capital badge on the website and the map", "30% off utility bills"] },
];
const levelOf = (n) => LEVELS[Math.min(LEVELS.length, Math.max(1, Number(n) || 1)) - 1];
// Utilities: a daily bill per shared plot (at least one), for each service that's switched on.
// Dec 2026 balance: $25 a day for both on one plot, so a small town can keep the lights on without one citizen paying
// for everything (it was $65).
export const UTILITY_RATES = { power: 1500, water: 1000 };
const CUT_AFTER_DAYS = 2;
// Local laws a town votes on. They apply on the town's shared plots in game (towns.py, plots.py).
export const LAWS = {
  no_pvp: { name: "No PvP", text: "Nobody can fight other players on the town's shared plots." },
  curfew: { name: "Curfew", text: "From 10 PM to 6 AM (Eastern), people from outside the town can't come onto the town's shared plots." },
  no_fire: { name: "No fire", text: "Nobody can use flint and steel or fire charges on the town's shared plots." },
};
const LAW_VOTE_HOURS = 48;      // unpaid for more than this many days' bills: both services are cut
const dollars = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const MAX_MEMBERS = LEVELS.at(-1).people;
const NOMINATE_HOURS = 24;     // candidates sign up
const VOTE_HOURS = 48;         // then everyone votes
const TERM_DAYS = 30;          // a mayor's term: a new election starts by itself after this (towns of 3 or more)
const COLORS = ["#2457eb", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#64748b"];
const ROLE_NAME = { mayor: "Mayor", official: "Government official", citizen: "Citizen" };

const isStaff = (user) => can(user, "mod_panel") || can(user, "admin_panel");

async function myPlayer(sql, user) {
  const [p] = await sql`SELECT p.xuid, p.gamertag FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  return p || null;
}
async function needPlayer(sql, user) {
  const p = await myPlayer(sql, user);
  if (!p) throw new HttpError(409, "Link your Minecraft account first (Account settings > Link), so your town works in game too.");
  return p;
}
async function membership(sql, xuid) {
  if (!xuid) return null;
  const [m] = await sql`SELECT m.town_id, m.role, m.joined_at FROM town_members m WHERE m.xuid = ${xuid}`;
  return m || null;
}
async function filtered(sql, text, max) {
  const check = checkMessage(text, compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`), { allowLinks: false, maxLength: max });
  if (!check.ok) throw new HttpError(400, check.message || "That isn't allowed.");
  return check.text;
}
async function memberUserIds(sql, townId, exceptXuid = null) {
  const rows = await sql`SELECT u.id FROM town_members m JOIN players p ON p.xuid = m.xuid JOIN users u ON u.mc_uuid = p.uuid
                          WHERE m.town_id = ${townId} AND m.xuid IS DISTINCT FROM ${exceptXuid}`;
  return rows.map((r) => Number(r.id));
}
async function userIdOf(sql, xuid) {
  const [u] = await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ${xuid}`;
  return u ? Number(u.id) : null;
}
const townUrl = (id, tab = "") => `/community#town-chat/${id}${tab ? `/${tab}` : ""}`;
async function systemLine(sql, townId, text) {
  await sql`INSERT INTO town_messages (town_id, xuid, name, body) VALUES (${townId}, NULL, 'Town', ${text})`;
}

// Every town with its people, for the plugin (also sent when it connects).
export async function townsState(sql) {
  const rows = await sql`SELECT t.id, t.name, t.color, t.mayor_xuid, t.level, t.power_on, t.water_on, t.utility_cut, t.permits_required, t.warp,
                                coalesce(array_agg(m.xuid) FILTER (WHERE m.xuid IS NOT NULL), '{}') AS members,
                                coalesce(array_agg(m.xuid) FILTER (WHERE m.role = 'official'), '{}') AS officials
                           FROM towns t LEFT JOIN town_members m ON m.town_id = t.id GROUP BY t.id`;
  const permits = await sql`SELECT town_id, plot_id, xuid FROM town_permits WHERE status = 'approved' AND plot_id IS NOT NULL`;
  const laws = await sql`SELECT town_id, law FROM town_laws`;
  return { type: "towns", towns: rows.map((t) => ({
    id: Number(t.id), name: t.name, color: t.color, mayor: t.mayor_xuid, members: t.members, officials: t.officials,
    level: Number(t.level) || 1, power: Boolean(t.power_on && !t.utility_cut), water: Boolean(t.water_on && !t.utility_cut), cut: Boolean(t.utility_cut),
    permitsRequired: Boolean(t.permits_required), warp: t.warp || null,
    permits: permits.filter((x) => Number(x.town_id) === Number(t.id)).map((x) => ({ plot: x.plot_id, xuid: x.xuid })),
    laws: laws.filter((x) => Number(x.town_id) === Number(t.id)).map((x) => x.law),
  })) };
}
async function sync(env, sql) {
  await toPlugin(env, await townsState(sql)).catch(() => {});
}

// ---------- elections ----------
async function openElection(sql, townId) {
  const [e] = await sql`SELECT * FROM town_elections WHERE town_id = ${townId} AND status IN ('nominating', 'voting') ORDER BY id DESC LIMIT 1`;
  return e || null;
}
async function startElection(env, sql, town, why) {
  if (await openElection(sql, town.id)) return false;
  const [e] = await sql`INSERT INTO town_elections (town_id, status, nominate_until, vote_until, reason)
                         VALUES (${town.id}, 'nominating', now() + ${`${NOMINATE_HOURS} hours`}::interval, now() + ${`${NOMINATE_HOURS + VOTE_HOURS} hours`}::interval, ${why})
                         ON CONFLICT DO NOTHING RETURNING id`;
  if (!e) return false;
  await sql`DELETE FROM town_petitions WHERE town_id = ${town.id}`;
  await systemLine(sql, town.id, `A mayor election has started (${why}). Citizens and officials can run for mayor for the next ${NOMINATE_HOURS} hours, then everyone in the town votes for ${VOTE_HOURS / 24} days.`);
  await notify(env, await memberUserIds(sql, town.id), "towns", { title: `${town.name}: mayor election`, body: `Run for mayor in the next ${NOMINATE_HOURS} hours, then vote.`, url: townUrl(town.id, "election"), tag: `town-election-${e.id}` }).catch(() => {});
  return true;
}

// Moves elections along: candidates -> voting -> result. Also starts elections when a mayor's term ends. Safe to run often.
export async function tick(env) {
  const sql = getDb(env);
  let changed = false;
  // The candidate list closes: no candidates = the mayor stays; one = they win unopposed; more = voting.
  for (const e of await sql`SELECT e.*, t.name, t.mayor_xuid FROM town_elections e JOIN towns t ON t.id = e.town_id WHERE e.status = 'nominating' AND e.nominate_until <= now()`) {
    const cands = await sql`SELECT c.xuid, c.name FROM town_candidates c JOIN town_members m ON m.xuid = c.xuid AND m.town_id = ${e.town_id} WHERE c.election_id = ${e.id}`;
    if (cands.length >= 2) {
      const [ok] = await sql`UPDATE town_elections SET status = 'voting' WHERE id = ${e.id} AND status = 'nominating' RETURNING id`;
      if (!ok) continue;
      await systemLine(sql, e.town_id, `Voting is open: ${cands.map((c) => c.name).join(", ")}. Everyone in the town has one vote until the polls close.`);
      await notify(env, await memberUserIds(sql, e.town_id), "towns", { title: `${e.name}: vote for mayor`, body: `${cands.length} candidates. Voting is open now.`, url: townUrl(e.town_id, "election"), tag: `town-election-${e.id}` }).catch(() => {});
    } else {
      await finish(env, sql, e, cands[0] || null, cands.length ? "unopposed" : "nobody");
    }
    changed = true;
  }
  for (const e of await sql`SELECT e.*, t.name, t.mayor_xuid FROM town_elections e JOIN towns t ON t.id = e.town_id WHERE e.status = 'voting' AND e.vote_until <= now()`) {
    const results = await tally(sql, e);
    const top = results[0]?.votes || 0;
    const tied = results.filter((r) => r.votes === top);
    // A tie: the sitting mayor keeps the job if they're in the tie, otherwise whoever signed up first.
    const winner = top === 0 ? (tied.find((r) => r.xuid === e.mayor_xuid) || null) : (tied.find((r) => r.xuid === e.mayor_xuid) || tied[0]);
    await finish(env, sql, e, winner, top === 0 ? "novotes" : "votes", results);
    changed = true;
  }
  // Terms: a mayor who has served 30 days faces an election (only in towns with 3 or more people).
  for (const t of await sql`SELECT t.* FROM towns t WHERE t.mayor_since < now() - ${`${TERM_DAYS} days`}::interval
                              AND (SELECT count(*) FROM town_members m WHERE m.town_id = t.id) >= 3
                              AND NOT EXISTS (SELECT 1 FROM town_elections e WHERE e.town_id = t.id AND (e.status IN ('nominating', 'voting') OR e.created_at > now() - ${`${TERM_DAYS} days`}::interval))
                            LIMIT 20`) {
    if (await startElection(env, sql, t, "the mayor's term is over")) changed = true;
  }
  if (await utilitiesTick(env, sql)) changed = true;
  if (await lawsTick(env, sql)) changed = true;
  if (changed) await sync(env, sql);
}

async function tally(sql, e) {
  const rows = await sql`SELECT c.xuid, c.name, c.created_at, count(v.voter_xuid)::int AS votes
                           FROM town_candidates c
                           JOIN town_members m ON m.xuid = c.xuid AND m.town_id = ${e.town_id}
                           LEFT JOIN town_votes v ON v.election_id = c.election_id AND v.candidate_xuid = c.xuid
                                                 AND EXISTS (SELECT 1 FROM town_members vm WHERE vm.xuid = v.voter_xuid AND vm.town_id = ${e.town_id})
                          WHERE c.election_id = ${e.id}
                          GROUP BY c.xuid, c.name, c.created_at ORDER BY votes DESC, c.created_at`;
  return rows.map((r) => ({ xuid: r.xuid, name: r.name, votes: Number(r.votes) }));
}

async function finish(env, sql, e, winner, how, results = []) {
  const [ok] = await sql`UPDATE town_elections SET status = 'done', winner_xuid = ${winner?.xuid || null}, decided_at = now(),
                                result = ${JSON.stringify(results)}::jsonb WHERE id = ${e.id} AND status IN ('nominating', 'voting') RETURNING id`;
  if (!ok) return;
  let line;
  if (winner && winner.xuid !== e.mayor_xuid) {
    const [old] = await sql`SELECT mayor_xuid FROM towns WHERE id = ${e.town_id}`;
    await sql`UPDATE towns SET mayor_xuid = ${winner.xuid}, mayor_since = now() WHERE id = ${e.town_id}`;
    await sql`UPDATE town_members SET role = 'citizen' WHERE town_id = ${e.town_id} AND role = 'mayor'`;
    await sql`UPDATE town_members SET role = 'mayor' WHERE town_id = ${e.town_id} AND xuid = ${winner.xuid}`;
    if (old?.mayor_xuid) await sql`UPDATE town_members SET role = 'official' WHERE town_id = ${e.town_id} AND xuid = ${old.mayor_xuid}`;
    line = how === "unopposed" ? `${winner.name} was the only candidate and is the new mayor.` : `${winner.name} won the election and is the new mayor!`;
    { const { postTimeline } = await import("./feed.js"); await postTimeline(sql, { kind: "election", xuid: winner.xuid, name: winner.name, title: `is the new mayor of ${e.name}`, detail: how === "unopposed" ? "The only candidate in the election." : "Won the town election.", icon: "crown", dedupe: `mayor:${e.id}` }); }
    const uid = await userIdOf(sql, winner.xuid);
    if (uid) await notify(env, [uid], "towns", { title: `You're the mayor of ${e.name}!`, body: "You can now add citizens and officials and run the town.", url: townUrl(e.town_id), tag: `town-election-${e.id}` }).catch(() => {});
  } else if (winner) {
    await sql`UPDATE towns SET mayor_since = now() WHERE id = ${e.town_id}`;
    line = how === "unopposed" ? `${winner.name} was the only candidate and stays mayor for another term.` : `${winner.name} won the election and stays mayor for another term.`;
  } else {
    await sql`UPDATE towns SET mayor_since = now() WHERE id = ${e.town_id}`;
    line = how === "nobody" ? "Nobody ran for mayor, so the election was called off. The mayor stays." : "Nobody voted, so the mayor stays.";
  }
  if (results.length) line += ` Votes: ${results.map((r) => `${r.name} ${r.votes}`).join(", ")}.`;
  await systemLine(sql, e.town_id, line);
  await notify(env, await memberUserIds(sql, e.town_id, winner?.xuid), "towns", { title: `${e.name}: election result`, body: line.slice(0, 180), url: townUrl(e.town_id, "election"), tag: `town-election-${e.id}` }).catch(() => {});
}

// ---------- reading ----------
// GET /api/towns: every town, and where I stand
export async function list(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const mine = await membership(sql, me?.xuid);
  const rows = await sql`
    SELECT t.id, t.name, t.motto, t.color, t.created_at, t.mayor_xuid, t.level, p.gamertag AS mayor_name, p.head_at, p.gamerpic_at, p.xuid,
           (SELECT count(*)::int FROM town_permits tp WHERE tp.town_id = t.id AND tp.status = 'pending' AND tp.staff_ok IS NULL) AS permits_waiting,
           (SELECT count(*)::int FROM town_members m WHERE m.town_id = t.id) AS people,
           (SELECT count(*)::int FROM town_plots tp WHERE tp.town_id = t.id) AS plots,
           (SELECT e.status FROM town_elections e WHERE e.town_id = t.id AND e.status IN ('nominating', 'voting') ORDER BY e.id DESC LIMIT 1) AS election,
           (SELECT max(tm.created_at) FROM town_messages tm WHERE tm.town_id = t.id AND tm.deleted_at IS NULL) AS last_message
      FROM towns t LEFT JOIN players p ON p.xuid = t.mayor_xuid
     ORDER BY (t.id = ${mine?.town_id || 0}) DESC, people DESC, t.id`;
  const asked = me ? await sql`SELECT town_id, kind FROM town_requests WHERE xuid = ${me.xuid}` : [];
  return json({
    ok: true,
    me: { linked: Boolean(me), name: me?.gamertag || null, townId: mine ? Number(mine.town_id) : null, role: mine?.role || null, staff: isStaff(user),
          asked: asked.filter((r) => r.kind === "ask").map((r) => Number(r.town_id)), invited: asked.filter((r) => r.kind === "invite").map((r) => Number(r.town_id)) },
    towns: rows.map((t) => ({
      id: Number(t.id), name: t.name, motto: t.motto, color: t.color, people: t.people, plots: t.plots, election: t.election || null,
      mayor: t.mayor_xuid ? { xuid: t.mayor_xuid, name: t.mayor_name, head: headUrlFor(t) } : null, lastMessage: t.last_message, createdAt: t.created_at,
      level: Number(t.level) || 1, capital: Number(t.level) >= 5, permitsWaiting: isStaff(user) ? t.permits_waiting : 0,
    })),
    colors: COLORS, max: MAX_MEMBERS,
  }, 200, { "Cache-Control": "no-store" });
}

// GET /api/towns/:id: people, plots, requests (mayor) and the election
export async function detail(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const id = Number(params.id) || 0;
  const [t] = await sql`SELECT * FROM towns WHERE id = ${id}`;
  if (!t) throw new HttpError(404, "That town doesn't exist any more.");
  const me = await myPlayer(sql, user);
  const mine = await membership(sql, me?.xuid);
  const inTown = mine && Number(mine.town_id) === id;
  const isMayor = inTown && t.mayor_xuid === me.xuid;
  const people = await sql`
    SELECT m.xuid, m.role, m.joined_at, p.gamertag, p.head_at, p.gamerpic_at, (p.online_at > now() - interval '150 seconds') AS online
      FROM town_members m JOIN players p ON p.xuid = m.xuid WHERE m.town_id = ${id}
     ORDER BY (m.role = 'mayor') DESC, (m.role = 'official') DESC, m.joined_at`;
  const plots = await sql`SELECT plot_id, label, owner_name, size, x, z FROM town_plots WHERE town_id = ${id} ORDER BY label`;
  const requests = isMayor || isStaff(user)
    ? await sql`SELECT r.xuid, r.kind, r.note, r.created_at, p.gamertag, p.head_at, p.gamerpic_at FROM town_requests r JOIN players p ON p.xuid = r.xuid WHERE r.town_id = ${id} ORDER BY r.created_at`
    : [];
  const e = await openElection(sql, id);
  const [last] = e ? [null] : await sql`SELECT * FROM town_elections WHERE town_id = ${id} AND status = 'done' ORDER BY id DESC LIMIT 1`;
  let election = null;
  if (e) {
    const cands = await tally(sql, e);
    const [my] = me ? await sql`SELECT candidate_xuid FROM town_votes WHERE election_id = ${e.id} AND voter_xuid = ${me.xuid}` : [];
    const pitches = new Map((await sql`SELECT xuid, pitch FROM town_candidates WHERE election_id = ${e.id}`).map((r) => [r.xuid, r.pitch]));
    const canVote = inTown && new Date(mine.joined_at) <= new Date(e.created_at);
    election = {
      id: Number(e.id), status: e.status, reason: e.reason, startedAt: e.created_at, nominateUntil: e.nominate_until, voteUntil: e.vote_until,
      // Vote counts stay hidden until the polls close.
      candidates: cands.map((c) => ({ xuid: c.xuid, name: c.name, pitch: pitches.get(c.xuid) || "", mine: c.xuid === me?.xuid, incumbent: c.xuid === t.mayor_xuid })),
      myVote: my?.candidate_xuid || null, canVote, canRun: inTown && e.status === "nominating",
    };
  }
  const [{ n: petition } = { n: 0 }] = await sql`SELECT count(*)::int AS n FROM town_petitions p JOIN town_members m ON m.xuid = p.xuid AND m.town_id = ${id} WHERE p.town_id = ${id}`;
  const [signed] = me ? await sql`SELECT 1 AS x FROM town_petitions WHERE town_id = ${id} AND xuid = ${me.xuid}` : [];
  return json({
    ok: true,
    town: { id: Number(t.id), name: t.name, motto: t.motto, about: t.about, color: t.color, createdAt: t.created_at, mayorSince: t.mayor_since, termDays: TERM_DAYS },
    me: { inTown, role: inTown ? mine.role : null, isMayor, staff: isStaff(user), canPost: Boolean(inTown), canModerate: Boolean(inTown && ["mayor", "official"].includes(mine.role)) || isStaff(user) },
    people: people.map((p) => ({ xuid: p.xuid, name: p.gamertag, head: headUrlFor(p), role: p.role, roleName: ROLE_NAME[p.role], online: Boolean(p.online), joinedAt: p.joined_at, me: p.xuid === me?.xuid })),
    plots: plots.map((p) => ({ id: p.plot_id, label: p.label, owner: p.owner_name, size: p.size, x: p.x, z: p.z })),
    requests: requests.map((r) => ({ xuid: r.xuid, name: r.gamertag, head: headUrlFor(r), kind: r.kind, note: r.note, at: r.created_at })),
    election,
    lastElection: last ? { decidedAt: last.decided_at, winner: last.winner_xuid, results: last.result || [] } : null,
    petition: { count: petition, needed: Math.max(2, Math.ceil(people.length / 3)), signed: Boolean(signed) },
    max: levelOf(t.level).people,
    gov: await govView(sql, t, { inTown, isMayor, staff: isStaff(user), xuid: me?.xuid || null }),
  }, 200, { "Cache-Control": "no-store" });
}

// GET /api/towns/:id/chat?after=<id>: anyone signed in can read a town's chat
export async function chat(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const id = Number(params.id) || 0;
  const me = await myPlayer(sql, user);
  const after = Number(url.searchParams.get("after")) || 0;
  const rows = after
    ? await sql`SELECT m.id, m.xuid, m.name, m.body, m.from_game, m.created_at, tm.role FROM town_messages m LEFT JOIN town_members tm ON tm.xuid = m.xuid AND tm.town_id = m.town_id
                 WHERE m.town_id = ${id} AND m.id > ${after} AND m.deleted_at IS NULL ORDER BY m.id LIMIT 100`
    : (await sql`SELECT m.id, m.xuid, m.name, m.body, m.from_game, m.created_at, tm.role FROM town_messages m LEFT JOIN town_members tm ON tm.xuid = m.xuid AND tm.town_id = m.town_id
                  WHERE m.town_id = ${id} AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 80`).reverse();
  const [gone] = after ? await sql`SELECT coalesce(array_agg(id), '{}') AS ids FROM town_messages WHERE town_id = ${id} AND deleted_at > now() - interval '2 minutes'` : [{ ids: [] }];
  return json({
    ok: true,
    messages: rows.map((m) => ({ id: Number(m.id), xuid: m.xuid, name: m.name, text: m.body, fromGame: m.from_game, at: m.created_at,
      role: m.role || null, mine: Boolean(me && m.xuid === me.xuid), system: !m.xuid })),
    deleted: (gone?.ids || []).map(Number),
  }, 200, { "Cache-Control": "no-store" });
}

// POST /api/towns/:id/chat { text }: only the town's citizens, officials and mayor
export async function send(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  if (user.muted_until && new Date(user.muted_until) > new Date()) throw new HttpError(403, "You're muted right now.");
  await rateLimit(env, "POLL_LIMITER", `townchat:${user.id}`);
  const sql = getDb(env);
  const id = Number(params.id) || 0;
  const me = await needPlayer(sql, user);
  const mine = await membership(sql, me.xuid);
  if (!mine || Number(mine.town_id) !== id) throw new HttpError(403, "Only this town's citizens and officials can post here. Ask the mayor to add you.");
  const text = await filtered(sql, String((await readJson(request)).text || "").trim(), 400);
  if (!text) throw new HttpError(400, "Type a message.");
  await sql`INSERT INTO town_messages (town_id, xuid, name, body) VALUES (${id}, ${me.xuid}, ${me.gamertag}, ${text})`;
  await toPlugin(env, { type: "towntalk", townId: id, name: me.gamertag, text }).catch(() => {});
  return json({ ok: true });
}

// From the plugin: /town <message> in game
export async function fromGame(env, msg) {
  const sql = getDb(env);
  const xuid = String(msg.xuid || "");
  const mine = await membership(sql, xuid);
  if (!mine || Number(msg.townId) !== Number(mine.town_id)) return;
  const text = String(msg.text || "").slice(0, 300).trim();
  if (text) await sql`INSERT INTO town_messages (town_id, xuid, name, body, from_game) VALUES (${mine.town_id}, ${xuid}, ${String(msg.name || "Player").slice(0, 32)}, ${text}, true)`;
}

// From the plugin: a plot was shared with a town (or stopped being shared). townId null = not shared.
export async function plotFromGame(env, msg) {
  const sql = getDb(env);
  const plotId = String(msg.plotId || "").slice(0, 20);
  if (!plotId) return;
  const townId = Number(msg.townId) || null;
  if (!townId) { await sql`DELETE FROM town_plots WHERE plot_id = ${plotId}`; return; }
  const [t] = await sql`SELECT id FROM towns WHERE id = ${townId}`;
  if (!t) return;
  await sql`INSERT INTO town_plots (plot_id, town_id, label, owner_xuid, owner_name, size, x, z)
            VALUES (${plotId}, ${townId}, ${String(msg.label || `Plot ${plotId}`).slice(0, 40)}, ${String(msg.ownerXuid || "")}, ${String(msg.ownerName || "").slice(0, 32)},
                    ${String(msg.size || "").slice(0, 12)}, ${Math.round(Number(msg.x) || 0)}, ${Math.round(Number(msg.z) || 0)})
            ON CONFLICT (plot_id) DO UPDATE SET town_id = EXCLUDED.town_id, label = EXCLUDED.label, owner_xuid = EXCLUDED.owner_xuid,
              owner_name = EXCLUDED.owner_name, size = EXCLUDED.size, x = EXCLUDED.x, z = EXCLUDED.z, updated_at = now()`;
}

// ---------- actions ----------
// POST /api/towns { action, townId?, ... }
export async function act(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "AUTH_LIMITER", `towns:${user.id}`);
  const b = await readJson(request);
  const sql = getDb(env);
  const staff = isStaff(user);
  const me = await needPlayer(sql, user);
  const mine = await membership(sql, me.xuid);
  const townId = Number(b.townId) || (mine ? Number(mine.town_id) : 0);
  const [t] = townId ? await sql`SELECT * FROM towns WHERE id = ${townId}` : [];
  const inTown = Boolean(t && mine && Number(mine.town_id) === Number(t.id));
  const isMayor = inTown && t.mayor_xuid === me.xuid;
  const done = async (message, extra = {}) => { await sync(env, sql); return json({ ok: true, message, ...extra }); };
  const needTown = () => { if (!t) throw new HttpError(404, "That town doesn't exist any more."); };
  const needMayor = () => { needTown(); if (!isMayor && !staff) throw new HttpError(403, "Only the mayor can do that."); };
  const needMember = () => { needTown(); if (!inTown) throw new HttpError(403, "You're not in this town."); };
  const target = async () => {
    const x = String(b.xuid || "");
    const [m] = await sql`SELECT m.xuid, m.role, p.gamertag FROM town_members m JOIN players p ON p.xuid = m.xuid WHERE m.town_id = ${t.id} AND m.xuid = ${x}`;
    if (!m) throw new HttpError(404, "They're not in this town.");
    return m;
  };
  const count = async (id) => Number((await sql`SELECT count(*)::int AS n FROM town_members WHERE town_id = ${id}`)[0].n);
  const cleanName = async (v) => {
    const name = String(v || "").replace(/\s+/g, " ").trim().slice(0, 28);
    if (name.length < 3) throw new HttpError(400, "Give the town a name (3 to 28 characters).");
    if (!/^[\p{L}\p{N} '&.-]+$/u.test(name)) throw new HttpError(400, "Use letters, numbers and spaces in the town name.");
    return filtered(sql, name, 28);
  };
  const cleanText = async (v, max) => { const s = String(v || "").trim().slice(0, max); return s ? filtered(sql, s, max) : ""; };
  const addMember = async (xuid, name) => {
    const cap = levelOf(t.level).people;
    if (await count(t.id) >= cap) throw new HttpError(409, `${t.name} is full (${cap} people at level ${levelOf(t.level).level}). Upgrading the town makes room for more.`);
    const [ok] = await sql`INSERT INTO town_members (town_id, xuid, role) VALUES (${t.id}, ${xuid}, 'citizen') ON CONFLICT (xuid) DO NOTHING RETURNING xuid`;
    if (!ok) throw new HttpError(409, `${name} is already in a town.`);
    await sql`DELETE FROM town_requests WHERE xuid = ${xuid}`;
    await systemLine(sql, t.id, `${name} is now a citizen of ${t.name}.`);
  };
  // Someone leaves (or is removed): their shared plots stop being shared; a leaving mayor hands over and an election starts.
  const removeMember = async (xuid, name, why) => {
    await sql`DELETE FROM town_members WHERE town_id = ${t.id} AND xuid = ${xuid}`;
    await sql`DELETE FROM town_votes v USING town_elections e WHERE v.election_id = e.id AND e.town_id = ${t.id} AND e.status <> 'done' AND v.voter_xuid = ${xuid}`;
    await sql`DELETE FROM town_candidates c USING town_elections e WHERE c.election_id = e.id AND e.town_id = ${t.id} AND e.status <> 'done' AND c.xuid = ${xuid}`;
    await sql`DELETE FROM town_petitions WHERE town_id = ${t.id} AND xuid = ${xuid}`;
    await sql`DELETE FROM town_plots WHERE town_id = ${t.id} AND owner_xuid = ${xuid}`;
    await systemLine(sql, t.id, why);
    if (t.mayor_xuid !== xuid) return "";
    const [next] = await sql`SELECT m.xuid, p.gamertag FROM town_members m JOIN players p ON p.xuid = m.xuid WHERE m.town_id = ${t.id}
                              ORDER BY (m.role = 'official') DESC, m.joined_at LIMIT 1`;
    if (!next) { await sql`DELETE FROM towns WHERE id = ${t.id}`; return " Nobody was left, so the town was closed."; }
    await sql`UPDATE towns SET mayor_xuid = ${next.xuid}, mayor_since = now() WHERE id = ${t.id}`;
    await sql`UPDATE town_members SET role = 'mayor' WHERE town_id = ${t.id} AND xuid = ${next.xuid}`;
    await systemLine(sql, t.id, `${next.gamertag} is the acting mayor until the town elects a new one.`);
    t.mayor_xuid = next.xuid;
    await startElection(env, sql, t, `${name} stepped down as mayor`);
    return ` ${next.gamertag} is the acting mayor and an election has started.`;
  };

  switch (b.action) {
    case "create": {
      if (mine) throw new HttpError(409, "Leave your town first. You can only be in one town.");
      const name = await cleanName(b.name);
      const motto = await cleanText(b.motto, 80);
      const color = COLORS.includes(b.color) ? b.color : COLORS[0];
      let nt;
      try { [nt] = await sql`INSERT INTO towns (name, motto, color, mayor_xuid) VALUES (${name}, ${motto}, ${color}, ${me.xuid}) RETURNING id`; }
      catch { throw new HttpError(409, "There's already a town with that name."); }
      await sql`INSERT INTO town_members (town_id, xuid, role) VALUES (${nt.id}, ${me.xuid}, 'mayor')`;
      await sql`DELETE FROM town_requests WHERE xuid = ${me.xuid}`;
      await systemLine(sql, nt.id, `${me.gamertag} founded ${name} and is its first mayor.`);
      { const { postTimeline } = await import("./feed.js"); await postTimeline(sql, { kind: "town", xuid: me.xuid, name: me.gamertag, title: `founded the town of ${name}`, detail: motto || "", icon: "homes", dedupe: `town:${nt.id}` }); }
      return done(`${name} is founded. You're the mayor!`, { townId: Number(nt.id) });
    }
    case "edit": {
      needMayor();
      const name = b.name !== undefined ? await cleanName(b.name) : t.name;
      const motto = b.motto !== undefined ? await cleanText(b.motto, 80) : t.motto;
      const about = b.about !== undefined ? await cleanText(b.about, 600) : t.about;
      const color = COLORS.includes(b.color) ? b.color : t.color;
      try { await sql`UPDATE towns SET name = ${name}, motto = ${motto}, about = ${about}, color = ${color} WHERE id = ${t.id}`; }
      catch { throw new HttpError(409, "There's already a town with that name."); }
      if (name !== t.name) await systemLine(sql, t.id, `The town is now called ${name}.`);
      return done("Saved.");
    }
    case "ask": {   // ask to become a citizen
      needTown();
      if (mine) throw new HttpError(409, Number(mine.town_id) === Number(t.id) ? "You're already in this town." : "Leave your town first. You can only be in one town.");
      const [inv] = await sql`SELECT 1 AS x FROM town_requests WHERE town_id = ${t.id} AND xuid = ${me.xuid} AND kind = 'invite'`;
      if (inv) { await addMember(me.xuid, me.gamertag); return done(`Welcome to ${t.name}!`); }
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM town_requests WHERE xuid = ${me.xuid} AND kind = 'ask'`;
      if (n >= 3) throw new HttpError(429, "You can ask up to 3 towns at a time. Cancel one first.");
      const note = await cleanText(b.note, 160);
      const [ok] = await sql`INSERT INTO town_requests (town_id, xuid, kind, note) VALUES (${t.id}, ${me.xuid}, 'ask', ${note}) ON CONFLICT DO NOTHING RETURNING xuid`;
      if (ok) {
        const uid = await userIdOf(sql, t.mayor_xuid);
        if (uid) await notify(env, [uid], "towns", { title: `${me.gamertag} wants to join ${t.name}`, body: note || "Open the town to accept or decline.", url: townUrl(t.id, "people"), tag: `town-ask-${t.id}-${me.xuid}` }).catch(() => {});
      }
      return done(`Asked. The mayor of ${t.name} decides.`);
    }
    case "cancel-ask": {
      needTown();
      await sql`DELETE FROM town_requests WHERE town_id = ${t.id} AND xuid = ${me.xuid} AND kind = 'ask'`;
      return done("Request cancelled.");
    }
    case "decline-invite": {
      needTown();
      await sql`DELETE FROM town_requests WHERE town_id = ${t.id} AND xuid = ${me.xuid} AND kind = 'invite'`;
      return done("Invite declined.");
    }
    case "invite": {   // the mayor invites a player by name (they say yes themselves)
      needMayor();
      const name = String(b.name || "").trim().slice(0, 32);
      const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${name})`;
      if (!p) throw new HttpError(404, `Nobody called ${name || "that"} has played on GalaxySMP.`);
      if (await membership(sql, p.xuid)) throw new HttpError(409, `${p.gamertag} is already in a town.`);
      const [asked] = await sql`SELECT 1 AS x FROM town_requests WHERE town_id = ${t.id} AND xuid = ${p.xuid} AND kind = 'ask'`;
      if (asked) { await addMember(p.xuid, p.gamertag); return done(`${p.gamertag} had asked to join, so they're in.`); }
      await sql`INSERT INTO town_requests (town_id, xuid, kind) VALUES (${t.id}, ${p.xuid}, 'invite') ON CONFLICT (town_id, xuid) DO UPDATE SET kind = 'invite', created_at = now()`;
      const uid = await userIdOf(sql, p.xuid);
      if (uid) await notify(env, [uid], "towns", { title: `You're invited to ${t.name}`, body: "Open the town to become a citizen.", url: townUrl(t.id), tag: `town-invite-${t.id}` }).catch(() => {});
      return done(`Invited ${p.gamertag}. They become a citizen when they accept.`);
    }
    case "cancel-invite": {
      needMayor();
      await sql`DELETE FROM town_requests WHERE town_id = ${t.id} AND xuid = ${String(b.xuid || "")} AND kind = 'invite'`;
      return done("Invite cancelled.");
    }
    case "accept":
    case "decline": {   // the mayor answers someone who asked to join
      needMayor();
      const [r] = await sql`SELECT r.xuid, p.gamertag FROM town_requests r JOIN players p ON p.xuid = r.xuid WHERE r.town_id = ${t.id} AND r.xuid = ${String(b.xuid || "")} AND r.kind = 'ask'`;
      if (!r) throw new HttpError(404, "That request isn't there any more.");
      const uid = await userIdOf(sql, r.xuid);
      if (b.action === "decline") {
        await sql`DELETE FROM town_requests WHERE town_id = ${t.id} AND xuid = ${r.xuid}`;
        return done(`Declined ${r.gamertag}.`);
      }
      if (await membership(sql, r.xuid)) { await sql`DELETE FROM town_requests WHERE xuid = ${r.xuid} AND town_id = ${t.id}`; throw new HttpError(409, `${r.gamertag} already joined another town.`); }
      await addMember(r.xuid, r.gamertag);
      if (uid) await notify(env, [uid], "towns", { title: `You're a citizen of ${t.name}`, body: "You can now post in the town chat and vote in its elections.", url: townUrl(t.id), tag: `town-in-${t.id}` }).catch(() => {});
      return done(`${r.gamertag} is now a citizen.`);
    }
    case "role": {   // the mayor marks someone as a citizen or a government official
      needMayor();
      const m = await target();
      if (m.role === "mayor") throw new HttpError(400, "The mayor's job changes through elections.");
      const role = b.role === "official" ? "official" : "citizen";
      await sql`UPDATE town_members SET role = ${role} WHERE town_id = ${t.id} AND xuid = ${m.xuid}`;
      await systemLine(sql, t.id, role === "official" ? `${m.gamertag} is now a government official.` : `${m.gamertag} is now a citizen.`);
      return done(role === "official" ? `${m.gamertag} is now a government official.` : `${m.gamertag} is now a citizen.`);
    }
    case "remove": {
      needMayor();
      const m = await target();
      if (m.role === "mayor") throw new HttpError(400, "The mayor can't be removed. Staff can close the town, or the town can elect someone else.");
      await removeMember(m.xuid, m.gamertag, `${m.gamertag} was removed from the town.`);
      return done(`${m.gamertag} was removed.`);
    }
    case "leave": {
      needMember();
      const extra = await removeMember(me.xuid, me.gamertag, `${me.gamertag} left the town.`);
      return done(`You left ${t.name}.${extra}`);
    }
    case "call-election": {   // the mayor (or staff) calls an election now
      needMayor();
      if (!await startElection(env, sql, t, isMayor ? "the mayor called it" : "staff called it")) throw new HttpError(409, "There's already an election running.");
      return done("The election has started.");
    }
    case "petition": {   // citizens ask for an election: a third of the town (at least 2 people) starts one
      needMember();
      if (await openElection(sql, t.id)) throw new HttpError(409, "There's already an election running.");
      if (b.undo) { await sql`DELETE FROM town_petitions WHERE town_id = ${t.id} AND xuid = ${me.xuid}`; return done("You took your name off."); }
      await sql`INSERT INTO town_petitions (town_id, xuid) VALUES (${t.id}, ${me.xuid}) ON CONFLICT DO NOTHING`;
      const people = await count(t.id);
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM town_petitions p JOIN town_members m ON m.xuid = p.xuid AND m.town_id = ${t.id} WHERE p.town_id = ${t.id}`;
      const needed = Math.max(2, Math.ceil(people / 3));
      if (n >= needed) { await startElection(env, sql, t, `${n} citizens asked for it`); return done("Enough people asked: the election has started!"); }
      return done(`You asked for an election. ${n} of ${needed} needed.`);
    }
    case "run": {   // sign up as a candidate
      needMember();
      const e = await openElection(sql, t.id);
      if (!e || e.status !== "nominating") throw new HttpError(409, "Candidates can only sign up before voting starts.");
      const pitch = await cleanText(b.pitch, 300);
      await sql`INSERT INTO town_candidates (election_id, xuid, name, pitch) VALUES (${e.id}, ${me.xuid}, ${me.gamertag}, ${pitch})
                ON CONFLICT (election_id, xuid) DO UPDATE SET pitch = EXCLUDED.pitch`;
      await systemLine(sql, t.id, `${me.gamertag} is running for mayor.`);
      return done("You're running for mayor. Good luck!");
    }
    case "withdraw": {
      needMember();
      const e = await openElection(sql, t.id);
      if (!e || e.status !== "nominating") throw new HttpError(409, "You can only drop out before voting starts.");
      await sql`DELETE FROM town_candidates WHERE election_id = ${e.id} AND xuid = ${me.xuid}`;
      return done("You dropped out of the election.");
    }
    case "vote": {
      needMember();
      const e = await openElection(sql, t.id);
      if (!e || e.status !== "voting") throw new HttpError(409, "Voting isn't open right now.");
      if (new Date(mine.joined_at) > new Date(e.created_at)) throw new HttpError(403, "You joined after this election started, so you can vote in the next one.");
      const [c] = await sql`SELECT xuid, name FROM town_candidates WHERE election_id = ${e.id} AND xuid = ${String(b.candidate || "")}`;
      if (!c) throw new HttpError(404, "That candidate isn't running.");
      await sql`INSERT INTO town_votes (election_id, voter_xuid, candidate_xuid) VALUES (${e.id}, ${me.xuid}, ${c.xuid})
                ON CONFLICT (election_id, voter_xuid) DO UPDATE SET candidate_xuid = EXCLUDED.candidate_xuid, created_at = now()`;
      return done(`You voted for ${c.name}. You can change your vote until the polls close.`);
    }
    case "delete-message": {   // the mayor, officials and staff can delete messages in the town chat
      needTown();
      if (!staff && !(inTown && ["mayor", "official"].includes(mine.role))) {
        const [own] = await sql`SELECT 1 AS x FROM town_messages WHERE id = ${Number(b.id) || 0} AND town_id = ${t.id} AND xuid = ${me.xuid}`;
        if (!own) throw new HttpError(403, "You can only delete your own messages.");
      }
      await sql`UPDATE town_messages SET deleted_at = now(), deleted_by = ${user.id} WHERE id = ${Number(b.id) || 0} AND town_id = ${t.id}`;
      return json({ ok: true, message: "Message deleted." });
    }
    case "close": {   // the mayor (or staff) closes the town for good; what's left in the treasury goes to the mayor's checking
      needMayor();
      const [gone] = await sql`DELETE FROM towns WHERE id = ${t.id} RETURNING treasury_cents, mayor_xuid`;
      if (gone && Number(gone.treasury_cents) > 0 && gone.mayor_xuid) {
        const bank = await import("./bank.js");
        const { checking } = await bank.playerAccounts(sql, gone.mayor_xuid);
        await bank.credit(sql, checking.id, Number(gone.treasury_cents), "town", `${t.name} closed: what was left in the treasury`);
      }
      return done(`${t.name} was closed.`);
    }
  }
  const gov = await govAct(env, sql, b, { t, me, mine, inTown, isMayor, staff, user, needTown, needMayor, needMember, done });
  if (gov) return gov;
  throw new HttpError(400, "Unknown action.");
}

// ---------- town government: treasury, upgrades, utilities and building permits ----------
const unitsOf = (plots) => Math.max(1, Number(plots) || 0);
function dailyBill(t, plots) {
  const per = (t.power_on ? UTILITY_RATES.power : 0) + (t.water_on ? UTILITY_RATES.water : 0);
  return Math.round(per * unitsOf(plots) * (100 - levelOf(t.level).discount) / 100);
}
async function plotCount(sql, townId) {
  return Number((await sql`SELECT count(*)::int AS n FROM town_plots WHERE town_id = ${townId}`)[0].n);
}
async function ledger(sql, townId, cents, kind, memo, who = null) {
  await sql`INSERT INTO town_ledger (town_id, cents, kind, memo, xuid, name) VALUES (${townId}, ${cents}, ${kind}, ${String(memo).slice(0, 140)}, ${who?.xuid || null}, ${who?.gamertag || null})`;
}
// Upgrade and utility money goes to the government's bank account (when the server has a government).
async function toGovernment(sql, cents, memo) {
  if (!(cents > 0)) return;
  try {
    const { government } = await import("./banks.js");
    const g = await government(sql);
    if (!g) return;
    const bank = await import("./bank.js");
    const acct = await bank.companyAccount(sql, g.id, g.name);
    await bank.credit(sql, acct.id, cents, "town", memo);
  } catch (e) { console.error("town payment to the government failed", e); }
}
// Pays what the town owes for utilities from the treasury, if it has enough. Turns cut services back on.
async function payDebt(env, sql, townId) {
  const [r] = await sql`
    WITH old AS (SELECT id, utility_debt_cents AS d, utility_cut AS was_cut FROM towns WHERE id = ${townId} FOR UPDATE)
    UPDATE towns t SET treasury_cents = t.treasury_cents - old.d, utility_debt_cents = 0, utility_cut = false
      FROM old WHERE t.id = old.id AND old.d > 0 AND t.treasury_cents >= old.d
    RETURNING old.d AS paid, old.was_cut, t.name`;
  if (!r) return 0;
  const paid = Number(r.paid);
  await ledger(sql, townId, -paid, "utilities", "Utility bill (power and water)");
  await toGovernment(sql, paid, `Utilities: ${r.name}`);
  if (r.was_cut) {
    await systemLine(sql, townId, `The utility bill is paid, so power and water are back on.`);
    await sync(env, sql);
  }
  return paid;
}

// Bills every town's utilities once a day. Unpaid for more than two days: power and water are cut in game.
async function utilitiesTick(env, sql) {
  let changed = false;
  for (const t of await sql`SELECT * FROM towns WHERE utility_due_at <= now() LIMIT 50`) {
    const bill = dailyBill(t, await plotCount(sql, t.id));
    const [r] = await sql`UPDATE towns SET utility_debt_cents = utility_debt_cents + ${bill},
                                 utility_due_at = greatest(utility_due_at + interval '1 day', now() + interval '1 hour')
                           WHERE id = ${t.id} AND utility_due_at <= now() RETURNING utility_debt_cents, utility_cut`;
    if (!r || !bill) continue;
    await payDebt(env, sql, t.id);
    const [now] = await sql`SELECT utility_debt_cents AS debt, utility_cut AS cut, treasury_cents FROM towns WHERE id = ${t.id}`;
    const debt = Number(now?.debt || 0);
    if (!debt) continue;
    if (!now.cut && debt > bill * CUT_AFTER_DAYS) {
      await sql`UPDATE towns SET utility_cut = true WHERE id = ${t.id}`;
      await systemLine(sql, t.id, `Power and water are cut off: the town owes ${dollars(debt)} in utility bills. Put money in the treasury to turn them back on.`);
      await notify(env, await memberUserIds(sql, t.id), "towns", { title: `${t.name}: power and water are off`, body: `The town owes ${dollars(debt)}. Put money in the treasury to turn them back on.`, url: townUrl(t.id, "treasury"), tag: `town-cut-${t.id}` }).catch(() => {});
      changed = true;
    } else if (debt === bill) {
      const uid = await userIdOf(sql, t.mayor_xuid);
      if (uid) await notify(env, [uid], "towns", { title: `${t.name}: utility bill unpaid`, body: `The treasury is short ${dollars(debt - Number(now.treasury_cents))}. Unpaid bills cut power and water after ${CUT_AFTER_DAYS} days.`, url: townUrl(t.id, "treasury"), tag: `town-bill-${t.id}` }).catch(() => {});
    }
  }
  return changed;
}

async function govView(sql, t, who) {
  const plots = await plotCount(sql, t.id);
  const lv = levelOf(t.level);
  const next = LEVELS[lv.level] || null;
  const insider = who.inTown || who.staff;
  const history = insider ? await sql`SELECT cents, kind, memo, name, created_at FROM town_ledger WHERE town_id = ${t.id} ORDER BY id DESC LIMIT 30` : [];
  const permits = await sql`SELECT tp.*, p.gamertag FROM town_permits tp LEFT JOIN players p ON p.xuid = tp.xuid
                             WHERE tp.town_id = ${t.id} AND (tp.status = 'approved' OR ${insider} OR tp.xuid = ${who.xuid || ""})
                             ORDER BY (tp.status = 'pending') DESC, tp.id DESC LIMIT 60`;
  const plotNames = new Map((await sql`SELECT plot_id, label FROM town_plots WHERE town_id = ${t.id}`).map((r) => [r.plot_id, r.label]));
  const rate = (k) => Math.round(UTILITY_RATES[k] * (100 - lv.discount) / 100);
  return {
    treasury: Number(t.treasury_cents) || 0,
    history: history.map((h) => ({ cents: Number(h.cents), kind: h.kind, memo: h.memo, name: h.name, at: h.created_at })),
    level: lv.level, levels: LEVELS, next, capital: lv.level >= 5,
    utilities: {
      power: Boolean(t.power_on), water: Boolean(t.water_on), cut: Boolean(t.utility_cut), debt: Number(t.utility_debt_cents) || 0,
      plots, units: unitsOf(plots), rates: { power: rate("power"), water: rate("water") }, daily: dailyBill(t, plots), nextBill: t.utility_due_at, cutAfterDays: CUT_AFTER_DAYS,
    },
    warp: t.warp ? { dim: t.warp.dim, x: t.warp.x, y: t.warp.y, z: t.warp.z } : null,
    permitsRequired: Boolean(t.permits_required),
    permits: permits.map((x) => ({
      id: Number(x.id), title: x.title, details: x.details, by: x.gamertag || "?", mine: x.xuid === who.xuid, status: x.status,
      plotId: x.plot_id, plot: x.plot_id ? (plotNames.get(x.plot_id) || `Plot ${x.plot_id}`) : null, x: x.x, z: x.z, size: x.size,
      mayorOk: x.mayor_ok, staffOk: x.staff_ok, note: x.note, at: x.created_at, decidedAt: x.decided_at,
    })),
    can: { deposit: who.inTown, manage: who.isMayor || who.staff, mayor: who.isMayor, staff: who.staff, apply: who.inTown },
    laws: await lawsView(sql, t, who),
  };
}

async function govAct(env, sql, b, c) {
  const { t, me, isMayor, staff, needTown, needMayor, needMember, done } = c;
  const memberIds = () => memberUserIds(sql, t.id);
  switch (b.action) {
    case "deposit": {   // a citizen puts money into the treasury from their bank checking account
      needMember();
      const cents = Math.round(Number(b.cents));
      if (!(cents >= 100 && cents <= 1_000_000_000)) throw new HttpError(400, "Put in between $1 and $10,000,000.");
      const bank = await import("./bank.js");
      const { checking } = await bank.playerAccounts(sql, me.xuid);
      const left = await bank.take(sql, checking.id, cents, "town", `To the ${t.name} treasury`);
      if (left === null) throw new HttpError(409, "There isn't enough in your checking account. Move money into checking in #Bank first.");
      const [ok] = await sql`UPDATE towns SET treasury_cents = treasury_cents + ${cents} WHERE id = ${t.id} RETURNING id`;
      if (!ok) { await bank.credit(sql, checking.id, cents, "town", `Back from ${t.name} (the town closed)`); throw new HttpError(404, "That town doesn't exist any more."); }
      await ledger(sql, t.id, cents, "deposit", `${me.gamertag} put money in`, me);
      const paid = await payDebt(env, sql, t.id);
      return done(`Put ${dollars(cents)} in the treasury.${paid ? ` ${dollars(paid)} of it paid the utility bill.` : ""}`);
    }
    case "pay-bill": {
      needMember();
      const paid = await payDebt(env, sql, t.id);
      if (!paid) throw new HttpError(409, Number(t.utility_debt_cents) ? `The treasury needs ${dollars(t.utility_debt_cents)} to pay the bill.` : "Nothing is owed.");
      return done(`Paid ${dollars(paid)} for utilities.`);
    }
    case "upgrade": {   // the mayor spends treasury money on the next level
      needMayor();
      const cur = levelOf(t.level);
      const next = LEVELS[cur.level];
      if (!next) throw new HttpError(409, `${t.name} is already at the top level.`);
      const [ok] = await sql`UPDATE towns SET treasury_cents = treasury_cents - ${next.cost}, level = ${next.level}
                              WHERE id = ${t.id} AND level = ${cur.level} AND treasury_cents >= ${next.cost} RETURNING id`;
      if (!ok) throw new HttpError(409, `Level ${next.level} costs ${dollars(next.cost)}. The treasury has ${dollars(t.treasury_cents)}.`);
      await ledger(sql, t.id, -next.cost, "upgrade", `Upgraded to level ${next.level}`, me);
      await toGovernment(sql, next.cost, `Town upgrade: ${t.name} to level ${next.level}`);
      await systemLine(sql, t.id, `${t.name} is now level ${next.level}! New: ${next.perks.join("; ")}. Room for ${next.people} people.`);
      await notify(env, await memberIds(), "towns", { title: `${t.name} reached level ${next.level}`, body: next.perks[0], url: townUrl(t.id, "treasury"), tag: `town-level-${t.id}` }).catch(() => {});
      return done(`${t.name} is now level ${next.level}.`);
    }
    case "utility": {   // the mayor switches power or water on or off (off = no bill, and no machines/water on the town's plots)
      needMayor();
      const on = Boolean(b.on);
      if (b.service === "power") await sql`UPDATE towns SET power_on = ${on} WHERE id = ${t.id}`;
      else if (b.service === "water") await sql`UPDATE towns SET water_on = ${on} WHERE id = ${t.id}`;
      else throw new HttpError(400, "Pick power or water.");
      const word = b.service === "power" ? "Power" : "Water";
      await systemLine(sql, t.id, `${word} was switched ${on ? "on" : "off"} for the town's shared plots.`);
      return done(on && t.utility_cut ? `${word} is switched on, but it stays off until the unpaid bill is paid.` : `${word} is ${on ? "on" : "off"}.`);
    }
    case "permits-required": {
      needMayor();
      await sql`UPDATE towns SET permits_required = ${Boolean(b.on)} WHERE id = ${t.id}`;
      await systemLine(sql, t.id, b.on ? "Building permits are now required: on the town's shared plots, only the plot's owner, its members and people with an approved permit for that plot can build." : "Building permits are no longer required on the town's shared plots.");
      return done(b.on ? "Permits are now required." : "Permits are no longer required.");
    }
    case "permit-apply": {   // ask for a building permit (the mayor and staff both approve it)
      needMember();
      const title = await cleanTextFor(sql, b.title, 80);
      if (title.length < 3) throw new HttpError(400, "Say what you want to build (at least 3 characters).");
      const details = await cleanTextFor(sql, b.details, 600);
      const size = String(b.size || "").replace(/[^0-9x× ]/gi, "").trim().slice(0, 20);
      let plotId = b.plotId ? String(b.plotId).slice(0, 20) : null;
      if (plotId) {
        const [tp] = await sql`SELECT plot_id FROM town_plots WHERE town_id = ${t.id} AND plot_id = ${plotId}`;
        if (!tp) throw new HttpError(400, "That plot isn't shared with the town.");
      }
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM town_permits WHERE xuid = ${me.xuid} AND status = 'pending'`;
      if (n >= 5) throw new HttpError(429, "You have 5 permits waiting already. Wait for an answer first.");
      const [row] = await sql`INSERT INTO town_permits (town_id, xuid, title, details, plot_id, x, z, size, mayor_ok)
                               VALUES (${t.id}, ${me.xuid}, ${title}, ${details}, ${plotId}, ${Math.round(Number(b.x) || 0)}, ${Math.round(Number(b.z) || 0)}, ${size}, ${isMayor ? true : null})
                               RETURNING id`;
      if (!isMayor) {
        const uid = await userIdOf(sql, t.mayor_xuid);
        if (uid) await notify(env, [uid], "permits", { title: `Building permit: ${title}`, body: `${me.gamertag} asked for a permit in ${t.name}.`, url: townUrl(t.id, "permits"), tag: `town-permit-${row.id}` }).catch(() => {});
      }
      return done(isMayor ? "Asked. Staff approve it next." : "Asked. The mayor and staff both need to approve it.");
    }
    case "permit-decide": {   // { id, ok, as: "mayor" | "staff", note }
      needTown();
      const as = b.as === "staff" ? "staff" : "mayor";
      if (as === "staff" && !staff) throw new HttpError(403, "Only staff (the government) can do that.");
      if (as === "mayor" && !isMayor) throw new HttpError(403, "Only the mayor can do that.");
      const [x] = await sql`SELECT * FROM town_permits WHERE id = ${Number(b.id) || 0} AND town_id = ${t.id}`;
      if (!x || x.status !== "pending") throw new HttpError(409, "That permit isn't waiting for an answer.");
      const ok = Boolean(b.ok);
      const note = await cleanTextFor(sql, b.note, 200);
      const mayorOk = as === "mayor" ? ok : x.mayor_ok;
      const staffOk = as === "staff" ? ok : x.staff_ok;
      const status = mayorOk === false || staffOk === false ? "declined" : mayorOk && staffOk ? "approved" : "pending";
      await sql`UPDATE town_permits SET mayor_ok = ${mayorOk}, staff_ok = ${staffOk}, status = ${status}, note = ${note || x.note},
                       decided_at = ${status === "pending" ? null : new Date().toISOString()} WHERE id = ${x.id}`;
      const uid = await userIdOf(sql, x.xuid);
      if (status === "approved") {
        await systemLine(sql, t.id, `Building permit #${x.id} approved: ${x.title}.`);
        if (uid) await notify(env, [uid], "permits", { title: "Building permit approved", body: `${x.title} (${t.name}). You can start building.`, url: townUrl(t.id, "permits"), tag: `town-permit-${x.id}` }).catch(() => {});
      } else if (status === "declined" && uid) {
        await notify(env, [uid], "permits", { title: "Building permit declined", body: `${x.title} (${t.name})${note ? `: ${note}` : ""}`, url: townUrl(t.id, "permits"), tag: `town-permit-${x.id}` }).catch(() => {});
      }
      return done(status === "approved" ? "Approved. The permit is active." : status === "declined" ? "Declined." : as === "mayor" ? "Approved by the mayor. Staff approve it next." : "Approved by staff. The mayor approves it next.");
    }
    case "law-propose": {   // a citizen asks the town to vote on bringing in (or ending) a law
      needMember();
      const law = String(b.law || "");
      if (!LAWS[law]) throw new HttpError(400, "Pick a law.");
      const [active] = await sql`SELECT 1 AS x FROM town_laws WHERE town_id = ${t.id} AND law = ${law}`;
      const [p] = await sql`INSERT INTO town_law_votes (town_id, law, enact, xuid, ends_at)
                             VALUES (${t.id}, ${law}, ${!active}, ${me.xuid}, now() + ${`${LAW_VOTE_HOURS} hours`}::interval)
                             ON CONFLICT DO NOTHING RETURNING id`;
      if (!p) throw new HttpError(409, `The town is already voting on ${LAWS[law].name}.`);
      await sql`INSERT INTO town_law_ballots (vote_id, xuid, yes) VALUES (${p.id}, ${me.xuid}, true)`;
      const what = `${active ? "ending" : "bringing in"} the law "${LAWS[law].name}"`;
      await systemLine(sql, t.id, `${me.gamertag} asked the town to vote on ${what}. Voting is open for ${LAW_VOTE_HOURS / 24} days.`);
      await notify(env, await memberIds(), "towns", { title: `${t.name}: vote on a law`, body: `${active ? "End" : "Bring in"} ${LAWS[law].name}?`, url: townUrl(t.id, "laws"), tag: `town-law-${p.id}` }).catch(() => {});
      return done("The vote has started. Your vote counts as yes.");
    }
    case "law-vote": {
      needMember();
      const [v] = await sql`SELECT * FROM town_law_votes WHERE id = ${Number(b.id) || 0} AND town_id = ${t.id} AND status = 'open'`;
      if (!v) throw new HttpError(409, "That vote has ended.");
      if (new Date(c.mine.joined_at) > new Date(v.created_at)) throw new HttpError(403, "You joined after this vote started, so you can vote on the next one.");
      await sql`INSERT INTO town_law_ballots (vote_id, xuid, yes) VALUES (${v.id}, ${me.xuid}, ${Boolean(b.yes)})
                ON CONFLICT (vote_id, xuid) DO UPDATE SET yes = EXCLUDED.yes`;
      await settleLaw(env, sql, v, false);
      return done(b.yes ? "You voted yes." : "You voted no.");
    }
    case "permit-cancel": {   // the applicant withdraws it; the mayor or staff revoke an approved one
      needTown();
      const [x] = await sql`SELECT * FROM town_permits WHERE id = ${Number(b.id) || 0} AND town_id = ${t.id}`;
      if (!x || !["pending", "approved"].includes(x.status)) throw new HttpError(409, "That permit can't be changed.");
      const own = me && x.xuid === me.xuid;
      if (!own && !isMayor && !staff) throw new HttpError(403, "Only the person who asked, the mayor or staff can do that.");
      await sql`UPDATE town_permits SET status = ${own && !isMayor && !staff ? "cancelled" : x.status === "approved" ? "revoked" : "cancelled"}, decided_at = now() WHERE id = ${x.id}`;
      if (x.status === "approved") await systemLine(sql, t.id, `Building permit #${x.id} (${x.title}) was ${own ? "given up" : "revoked"}.`);
      return done(x.status === "approved" ? "The permit is no longer active." : "Withdrawn.");
    }
  }
  return null;
}
async function cleanTextFor(sql, v, max) { const s = String(v || "").trim().slice(0, max); return s ? filtered(sql, s, max) : ""; }

// From the plugin: the mayor set the town warp where they stand (/town setwarp, in one of the town's shared plots).
export async function warpFromGame(env, msg) {
  const sql = getDb(env);
  const townId = Number(msg.townId) || 0;
  const [t] = await sql`SELECT id, name, mayor_xuid, level FROM towns WHERE id = ${townId}`;
  if (!t || t.mayor_xuid !== String(msg.xuid || "") || levelOf(t.level).level < 2) return;
  const n = (v) => Math.round((Number(v) || 0) * 10) / 10;
  const warp = { dim: String(msg.dim || "Overworld").slice(0, 20), x: n(msg.x), y: n(msg.y), z: n(msg.z) };
  await sql`UPDATE towns SET warp = ${JSON.stringify(warp)}::jsonb WHERE id = ${t.id}`;
  await systemLine(sql, t.id, "The mayor set a new town warp. Type /town warp in game to go there.");
  await sync(env, sql);
}

// ---------- local laws ----------
async function lawsView(sql, t, who) {
  const active = await sql`SELECT law, enacted_at FROM town_laws WHERE town_id = ${t.id}`;
  const votes = await sql`SELECT v.*, p.gamertag,
                                 (SELECT count(*)::int FROM town_law_ballots b WHERE b.vote_id = v.id AND b.yes) AS yes,
                                 (SELECT count(*)::int FROM town_law_ballots b WHERE b.vote_id = v.id AND NOT b.yes) AS no,
                                 (SELECT b.yes FROM town_law_ballots b WHERE b.vote_id = v.id AND b.xuid = ${who.xuid || ""}) AS mine
                            FROM town_law_votes v LEFT JOIN players p ON p.xuid = v.xuid
                           WHERE v.town_id = ${t.id} AND (v.status = 'open' OR v.decided_at > now() - interval '14 days')
                           ORDER BY (v.status = 'open') DESC, v.id DESC LIMIT 20`;
  return {
    all: Object.entries(LAWS).map(([key, l]) => ({ key, name: l.name, text: l.text, active: active.some((a) => a.law === key),
      since: active.find((a) => a.law === key)?.enacted_at || null, voting: votes.some((v) => v.law === key && v.status === "open") })),
    votes: votes.map((v) => ({ id: Number(v.id), law: v.law, name: LAWS[v.law]?.name || v.law, enact: v.enact, by: v.gamertag || "?", status: v.status,
      yes: v.yes, no: v.no, mine: v.mine, endsAt: v.ends_at, at: v.created_at })),
    hours: LAW_VOTE_HOURS,
  };
}
// Ends a law vote when its time is up (or early, once everyone who can vote has voted). Passes with more yes than no and at least 2 yes votes (1 in a town of one).
async function settleLaw(env, sql, v, timeUp) {
  const [r] = await sql`SELECT (SELECT count(*)::int FROM town_law_ballots b JOIN town_members m ON m.xuid = b.xuid AND m.town_id = ${v.town_id} WHERE b.vote_id = ${v.id} AND b.yes) AS yes,
                               (SELECT count(*)::int FROM town_law_ballots b JOIN town_members m ON m.xuid = b.xuid AND m.town_id = ${v.town_id} WHERE b.vote_id = ${v.id} AND NOT b.yes) AS no,
                               (SELECT count(*)::int FROM town_members m WHERE m.town_id = ${v.town_id} AND m.joined_at <= ${v.created_at}) AS voters`;
  const yes = Number(r.yes), no = Number(r.no), voters = Number(r.voters);
  if (!timeUp && yes + no < voters) return false;
  const passed = yes > no && yes >= Math.min(2, Math.max(1, voters));
  const [ok] = await sql`UPDATE town_law_votes SET status = ${passed ? "passed" : "failed"}, decided_at = now() WHERE id = ${v.id} AND status = 'open' RETURNING id`;
  if (!ok) return false;
  const law = LAWS[v.law];
  if (passed && v.enact) await sql`INSERT INTO town_laws (town_id, law) VALUES (${v.town_id}, ${v.law}) ON CONFLICT DO NOTHING`;
  if (passed && !v.enact) await sql`DELETE FROM town_laws WHERE town_id = ${v.town_id} AND law = ${v.law}`;
  const line = passed ? (v.enact ? `The town voted for a new law: ${law.name}. ${law.text}` : `The town voted to end the law ${law.name}.`)
    : `The vote on ${v.enact ? "bringing in" : "ending"} ${law.name} didn't pass (${yes} yes, ${no} no).`;
  await systemLine(sql, v.town_id, line);
  if (passed) await sync(env, sql);
  return passed;
}
async function lawsTick(env, sql) {
  let changed = false;
  for (const v of await sql`SELECT * FROM town_law_votes WHERE status = 'open' AND ends_at <= now() LIMIT 50`) {
    if (await settleLaw(env, sql, v, true)) changed = true;
  }
  return changed;
}
