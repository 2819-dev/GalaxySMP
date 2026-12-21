// Player towns: a town has a mayor, citizens and government officials, shared plots in game and its own chat.
// Everyone can browse the towns and read their chats in Community > #Town Chat; only the town's citizens,
// officials and mayor can post there (the mayor marks people as citizens or officials). Mayors are elected by
// the town: an election has a few days for candidates, then a few days of voting. It starts when the mayor calls it,
// when a third of the town asks for one, when the mayor's 30-day term ends, or when the mayor leaves.
// A player is in at most one town. In game: /town (info and the town chat) and shared town plots (plots.py, towns.py).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { checkMessage, compileWordList } from "../lib/filter.js";
import { headUrlFor } from "./heads.js";
import { notify } from "./notify.js";
import { toPlugin } from "./economy.js";

const MAX_MEMBERS = 60;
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
  const rows = await sql`SELECT t.id, t.name, t.color, t.mayor_xuid,
                                coalesce(array_agg(m.xuid) FILTER (WHERE m.xuid IS NOT NULL), '{}') AS members,
                                coalesce(array_agg(m.xuid) FILTER (WHERE m.role = 'official'), '{}') AS officials
                           FROM towns t LEFT JOIN town_members m ON m.town_id = t.id GROUP BY t.id`;
  return { type: "towns", towns: rows.map((t) => ({ id: Number(t.id), name: t.name, color: t.color, mayor: t.mayor_xuid, members: t.members, officials: t.officials })) };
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
    SELECT t.id, t.name, t.motto, t.color, t.created_at, t.mayor_xuid, p.gamertag AS mayor_name, p.head_at, p.gamerpic_at, p.xuid,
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
    max: MAX_MEMBERS,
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
    if (await count(t.id) >= MAX_MEMBERS) throw new HttpError(409, `${t.name} is full (${MAX_MEMBERS} people).`);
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
    case "close": {   // the mayor (or staff) closes the town for good
      needMayor();
      await sql`DELETE FROM towns WHERE id = ${t.id}`;
      return done(`${t.name} was closed.`);
    }
  }
  throw new HttpError(400, "Unknown action.");
}
