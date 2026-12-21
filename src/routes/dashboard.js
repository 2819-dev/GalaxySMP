// The signed-in home dashboard, the live parts of the Server Status page, and the Gallery (#Builds > Gallery).
//
// GET /api/dashboard           your money, bank, town, work, jobs, unread messages and notifications, and what's on today
// GET /api/status/live         server health (ticks per second, for everyone) and the newest #Chat lines (members only)
// GET /api/gallery?album=&player=&before=
//                              photos from around GalaxySMP in albums: phone Camera shots, the Screenshots wall, Builds,
//                              plot photos and pictures shared in public channels. Members only, like the pictures themselves.
import { getDb } from "../lib/db.js";
import { json } from "../lib/http.js";
import { getUser, requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { unreadCount } from "./notify.js";
import { voiceStub } from "./voice.js";

const num = (v) => Number(v || 0);

// ---------- the home dashboard ----------
export async function dashboard(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const [p] = await sql`SELECT p.xuid, p.gamertag, p.balance_cents, p.balance_at, p.streak, p.last_daily, p.playtime_s
                          FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  const xuid = p?.xuid || null;
  const none = Promise.resolve([]);
  const [bank, town, work, owned, board, inbox, latest, dms, events, playerEvents, tickets] = await Promise.all([
    xuid ? sql`SELECT kind, sum(balance_cents) AS cents FROM bank_accounts WHERE xuid = ${xuid} AND kind IN ('checking', 'savings') GROUP BY kind` : none,
    xuid ? sql`SELECT t.id, t.name, t.color, t.level, t.treasury_cents, m.role,
                      (SELECT count(*)::int FROM town_members x WHERE x.town_id = t.id) AS people
                 FROM town_members m JOIN towns t ON t.id = m.town_id WHERE m.xuid = ${xuid}` : none,
    xuid ? sql`SELECT c.id, c.name, e.title, e.wage_cents FROM company_employees e JOIN companies c ON c.id = e.company_id
                WHERE e.xuid = ${xuid} AND c.status = 'active' ORDER BY e.hired_at LIMIT 4` : none,
    xuid ? sql`SELECT c.id, c.name, CASE WHEN c.owner_xuid = ${xuid} THEN 'Founder' ELSE 'Co-Founder' END AS title
                 FROM companies c WHERE c.status = 'active' AND (c.owner_xuid = ${xuid}
                   OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid} AND m.role = 'cofounder'))
                ORDER BY c.id LIMIT 4` : none,
    sql`SELECT id, title, status, reward_cents, poster_id = ${user.id} AS mine FROM jobs
         WHERE (poster_id = ${user.id} OR worker_id = ${user.id}) AND status IN ('open', 'taken', 'submitted')
         ORDER BY created_at DESC LIMIT 4`,
    unreadCount(sql, user.id).catch(() => 0),
    sql`SELECT id, kind, title, body, url, created_at FROM notifications
         WHERE user_id = ${user.id} AND read_at IS NULL ORDER BY created_at DESC LIMIT 4`,
    sql`SELECT coalesce(sum(CASE WHEN user_a = ${user.id} THEN a_unread ELSE b_unread END), 0)::int AS n
          FROM dm_threads WHERE user_a = ${user.id} OR user_b = ${user.id}`,
    // "today": anything on now or starting in the next 24 hours
    sql`SELECT id, title, kind, location, starts_at, ends_at FROM events
         WHERE deleted_at IS NULL AND starts_at < now() + interval '24 hours' AND coalesce(ends_at, starts_at + interval '2 hours') > now()
         ORDER BY starts_at LIMIT 5`,
    sql`SELECT id, title, kind, place, host_name, starts_at, ends_at, price_cents FROM player_events
         WHERE status = 'scheduled' AND starts_at < now() + interval '24 hours' AND ends_at > now()
         ORDER BY starts_at LIMIT 5`.catch(() => []),
    xuid ? sql`SELECT event_id FROM event_tickets WHERE xuid = ${xuid} AND status = 'valid'`.catch(() => []) : none,
  ]);
  const acct = Object.fromEntries(bank.map((r) => [r.kind, num(r.cents)]));
  const t = town[0];
  const mine = new Set(tickets.map((r) => Number(r.event_id)));
  const today = [
    ...events.map((e) => ({ title: e.title, where: e.location || "", startsAt: e.starts_at, endsAt: e.ends_at, by: "GalaxySMP", url: "/community#events" })),
    ...playerEvents.map((e) => ({ title: e.title, where: e.place || "", startsAt: e.starts_at, endsAt: e.ends_at, by: e.host_name,
      price: num(e.price_cents), ticket: mine.has(Number(e.id)), url: "/community#events/player" })),
  ].sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)).slice(0, 6);
  const plan = await planDay(sql, user, p, { hasBank: bank.length > 0, town: t, working: work.length + owned.length > 0, today, jobs: board }).catch((e) => { console.error("plan", e); return []; });
  return json({
    ok: true,
    name: p?.gamertag || user.username,
    linked: Boolean(xuid),
    money: {
      wallet: p ? num(p.balance_cents) : null, walletAt: p?.balance_at || null,
      checking: acct.checking ?? null, savings: acct.savings ?? null, hasBank: bank.length > 0,
    },
    streak: p ? { days: num(p.streak), claimedToday: p.last_daily ? String(new Date(p.last_daily).toISOString()).slice(0, 10) === new Date().toISOString().slice(0, 10) : false } : null,
    town: t ? { id: Number(t.id), name: t.name, color: t.color, level: num(t.level) || 1, role: t.role, people: t.people, treasury: num(t.treasury_cents) } : null,
    work: [
      ...owned.map((c) => ({ companyId: Number(c.id), company: c.name, title: c.title, wage: null })),
      ...work.filter((w) => !owned.some((c) => Number(c.id) === Number(w.id))).map((w) => ({ companyId: Number(w.id), company: w.name, title: w.title || "Employee", wage: num(w.wage_cents) })),
    ].slice(0, 4),
    jobs: board.map((j) => ({ id: Number(j.id), title: j.title, status: j.status, reward: num(j.reward_cents), mine: j.mine })),
    inbox: { unread: inbox, latest: latest.map((n) => ({ id: Number(n.id), kind: n.kind, title: n.title, body: n.body, url: n.url, at: n.created_at })) },
    messages: dms[0]?.n || 0,
    today,
    plan,
  }, 200, { "Cache-Control": "no-store" });
}

// ---------- Plan your day: what's worth doing today, most urgent first ----------
// Each item: { icon, text, sub, url, urgent }. Bills and offers waiting come first, then today's tickets and
// the daily reward, then the next milestone, then a few starter ideas for anyone who hasn't tried Biz, Bank or towns.
async function planDay(sql, user, p, { hasBank, town, working, today, jobs }) {
  const xuid = p?.xuid || null;
  const items = [];
  const at = (d) => new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" }) + " Eastern";
  const none = Promise.resolve([]);
  const [bills, loans, trades, vote] = await Promise.all([
    xuid ? sql`SELECT cents - paid_cents AS owed, due_at, status FROM bank_tax_bills WHERE xuid = ${xuid} AND status IN ('due', 'overdue') ORDER BY due_at LIMIT 3`.catch(() => []) : none,
    xuid ? sql`SELECT kind, missed, plot_label FROM bank_loans WHERE xuid = ${xuid} AND status = 'active' AND missed > 0 LIMIT 3`.catch(() => []) : none,
    xuid ? sql`SELECT count(*)::int AS n FROM trades WHERE buyer_xuid = ${xuid} AND status = 'pending'`.catch(() => []) : none,
    xuid && town ? sql`SELECT e.id, e.status, e.vote_until FROM town_elections e WHERE e.town_id = ${town.id} AND e.status = 'voting'
                         AND NOT EXISTS (SELECT 1 FROM town_votes v WHERE v.election_id = e.id AND v.voter_xuid = ${xuid}) LIMIT 1`.catch(() => []) : none,
  ]);
  for (const b of bills) {
    items.push({ icon: "bank", urgent: true, text: `${b.status === "overdue" ? "Overdue: pay" : "Pay"} your property tax ($${Math.ceil(num(b.owed) / 100).toLocaleString("en-US")})`,
      sub: b.status === "overdue" ? "It's past due" : `Due ${at(b.due_at)}`, url: "/community#bank" });
  }
  for (const l of loans) {
    items.push({ icon: "alert", urgent: true, text: `Your ${l.kind === "mortgage" ? `mortgage${l.plot_label ? ` on ${l.plot_label}` : ""}` : "loan"} missed ${l.missed === 1 ? "a payment" : `${l.missed} payments`}`,
      sub: "Put money in checking before the next weekly payment", url: "/community#bank" });
  }
  const offers = trades[0]?.n || 0;
  if (offers) items.push({ icon: "handshake", urgent: true, text: `${offers === 1 ? "A trade offer is" : `${offers} trade offers are`} waiting for you`, sub: "Accept or decline before they expire", url: "/community#marketplace/trades" });
  if (vote[0]) items.push({ icon: "crown", urgent: true, text: `Vote for mayor of ${town.name}`, sub: `Voting closes ${at(vote[0].vote_until)}`, url: `/community#town-chat/${town.id}` });
  for (const j of jobs.filter((j) => !j.mine && j.status === "taken").slice(0, 2)) {
    items.push({ icon: "briefcase", text: `Finish your job: ${j.title}`, sub: `$${(num(j.reward_cents) / 100).toLocaleString("en-US")} when it's approved`, url: "/community#marketplace/jobs" });
  }
  for (const e of today.filter((e) => e.ticket)) items.push({ icon: "calendar", text: `You have a ticket: ${e.title}`, sub: at(e.startsAt), url: e.url });
  if (p && !(p.last_daily && new Date(p.last_daily).toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10))) {
    items.push({ icon: "gift", text: "Claim your daily reward in game", sub: num(p.streak) ? `Type /daily to keep your ${num(p.streak)}-day streak` : "Type /daily to start a streak", url: null });
  }
  if (xuid) {
    const { milestonesFor } = await import("./milestones.js");
    const next = (await milestonesFor(sql, xuid, user.id)).filter((m) => !m.unlocked)
      .sort((a, b) => b.value / b.target - a.value / a.target)[0];
    if (next) items.push({ icon: next.icon, text: `Next milestone: ${next.name}`, sub: next.target > 1 ? `${next.desc} (${next.money ? `$${Math.floor(next.value / 100).toLocaleString("en-US")} of $${(next.target / 100).toLocaleString("en-US")}` : `${next.value} of ${next.target}`})` : next.desc, url: `/player/${encodeURIComponent(p.gamertag)}` });
    if (!hasBank) items.push({ icon: "bank", text: "Open a bank account", sub: "Earn interest, get a card and borrow money", url: "/community#bank" });
    if (!working) items.push({ icon: "briefcase", text: "Get a job or start a company", sub: "Find work on the jobs board or in Biz", url: "/biz/" });
    if (!town) items.push({ icon: "homes", text: "Join a town", sub: "Find neighbours and shared plots in #Town Chat", url: "/community#town-chat" });
  } else {
    items.push({ icon: "link", text: "Link your Minecraft account", sub: "So your money, work and town show up here", url: "/account" });
  }
  return items.slice(0, 7);
}

// ---------- Server Status: health and live chat ----------
export function healthWord(tps) {
  if (!Number.isFinite(tps)) return null;
  return tps >= 19 ? "Smooth" : tps >= 15 ? "A little slow" : "Laggy";
}

export async function live(request, env) {
  const user = await getUser(request, env).catch(() => null);
  const sql = getDb(env);
  const [[h], chat] = await Promise.all([
    sql`SELECT at, (data->>'tps')::float AS tps, (data->>'avgTps')::float AS avg, (data->>'mspt')::float AS mspt
          FROM server_health WHERE at > now() - interval '3 minutes' ORDER BY at DESC LIMIT 1`.catch(() => []),
    user ? sql`SELECT m.id, m.content, m.created_at, m.game_xuid, m.image_id, coalesce(m.game_name, u.username) AS name, u.is_bot
                 FROM messages m JOIN channels c ON c.id = m.channel_id LEFT JOIN users u ON u.id = m.user_id
                WHERE c.slug = 'chat' AND m.deleted_at IS NULL AND m.kind IS DISTINCT FROM 'presence' AND m.thread_root IS NULL
                ORDER BY m.id DESC LIMIT 25` : Promise.resolve(null),
  ]);
  const tps = h ? Math.min(20, Number(h.avg ?? h.tps)) : null;
  return json({
    ok: true,
    health: h ? { at: h.at, tps: Math.round(tps * 10) / 10, mspt: h.mspt == null ? null : Math.round(h.mspt * 10) / 10, word: healthWord(tps) } : null,
    chat: chat ? chat.reverse().map((m) => ({
      id: Number(m.id), name: m.name || "Someone", game: Boolean(m.game_xuid), bot: Boolean(m.is_bot), at: m.created_at,
      text: String(m.content || "").replace(/§./g, "").replace(/\s+/g, " ").trim().slice(0, 300) || (m.image_id ? "[picture]" : ""),
    })).filter((m) => m.text) : null,
  }, 200, { "Cache-Control": "private, max-age=10" });
}

// ---------- the Gallery ----------
export const ALBUMS = {
  all: "Everything",
  camera: "Camera",
  screenshots: "Screenshots",
  builds: "Builds",
  plots: "Plots",
  chat: "Shared in chat",
};
const PAGE = 48;

export async function gallery(request, env, ctx, url) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const album = ALBUMS[url.searchParams.get("album")] ? url.searchParams.get("album") : "all";
  const player = String(url.searchParams.get("player") || "").trim().toLowerCase().slice(0, 32) || null;
  const beforeRaw = url.searchParams.get("before");
  const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw).toISOString() : new Date(Date.now() + 60_000).toISOString();
  const want = (a) => album === "all" || album === a;
  const none = Promise.resolve([]);
  const staff = can(user, "staff_chat");

  // pictures in channels (the in-game Camera marks its own), and the #Builds walls
  const [pics, walls, plotRows] = await Promise.all([
    want("camera") || want("chat") ? sql`
      SELECT i.id, i.width, i.height, i.source, m.created_at, m.content, c.slug, c.name AS channel, coalesce(m.game_name, u.username) AS author
        FROM messages m JOIN message_images i ON i.id = m.image_id JOIN channels c ON c.id = m.channel_id LEFT JOIN users u ON u.id = m.user_id
       WHERE m.image_id IS NOT NULL AND m.deleted_at IS NULL AND c.kind = 'text' AND NOT c.hidden AND (NOT c.staff_only OR ${staff})
         AND m.created_at <= ${before}::timestamptz
         AND (${album} = 'all' OR (${album} = 'camera') = (coalesce(i.source, '') = 'camera'))
         AND (${player}::text IS NULL OR lower(coalesce(m.game_name, u.username)) = ${player})
       ORDER BY m.created_at DESC LIMIT ${PAGE}` : none,
    want("screenshots") || want("builds") ? sql`
      SELECT b.id AS build_id, b.kind, b.title, b.created_at, u.username AS author,
             (SELECT json_agg(json_build_object('id', i.id, 'w', i.width, 'h', i.height) ORDER BY i.position) FROM build_images i WHERE i.build_id = b.id) AS images
        FROM builds b JOIN users u ON u.id = b.user_id
       WHERE b.deleted_at IS NULL AND b.created_at <= ${before}::timestamptz
         AND (${album} = 'all' OR b.kind = ${album === "screenshots" ? "shot" : "build"})
         AND (${player}::text IS NULL OR lower(u.username) = ${player})
       ORDER BY b.created_at DESC LIMIT ${PAGE}` : none,
    want("plots") ? sql`SELECT id, plot_id, width, height, created_at FROM plot_photos WHERE created_at <= ${before}::timestamptz ORDER BY created_at DESC LIMIT ${PAGE * 2}` : none,
  ]);

  // plot photos: only plots that aren't hidden (or your own), named like the map does
  let plots = [];
  if (plotRows.length) {
    const live = await voiceStub(env).fetch("https://voice/internal/map").then((r) => r.json()).catch(() => ({}));
    const [me] = await sql`SELECT p.xuid FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
    const byId = new Map((live.plots || []).filter((p) => p.kind === "plot" && p.ownerXuid).map((p) => [String(p.id), p]));
    plots = plotRows.map((r) => ({ r, p: byId.get(String(r.plot_id)) })).filter(({ p }) => {
      if (!p) return false;
      const vis = p.visibility || (p.public ? "public" : "hidden");
      return vis !== "hidden" || p.ownerXuid === me?.xuid;
    }).filter(({ p }) => !player || String(p.owner || "").toLowerCase() === player);
  }

  const items = [
    ...pics.map((r) => ({
      key: `m${r.id}`, src: `/api/chat/images/${r.id}`, w: r.width, h: r.height, at: r.created_at, by: r.author || "Someone",
      album: r.source === "camera" ? "camera" : "chat", caption: String(r.content || "").replace(/§./g, "").trim().slice(0, 200),
      where: `#${r.channel}`, link: `/community#${r.slug}`,
    })),
    ...walls.flatMap((b) => (b.images || []).map((i, n) => ({
      key: `b${i.id}`, src: `/api/community/builds/image/${i.id}`, w: i.w, h: i.h, at: b.created_at, by: b.author,
      album: b.kind === "shot" ? "screenshots" : "builds", caption: n === 0 ? b.title : `${b.title} (${n + 1})`,
      where: b.kind === "shot" ? "Screenshots" : "Builds", link: b.kind === "shot" ? "/community#builds/screenshots" : "/community#builds",
    }))),
    ...plots.map(({ r, p }) => ({
      key: `p${r.id}`, src: `/api/map/plot-photo/${r.id}`, w: r.width, h: r.height, at: r.created_at, by: p.owner || "Someone",
      album: "plots", caption: p.label || `${p.owner}'s plot`, where: "Plot", link: "/map",
    })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, PAGE);

  return json({
    ok: true, album, albums: Object.entries(ALBUMS).map(([key, name]) => ({ key, name })),
    items, next: items.length === PAGE ? items.at(-1).at : null,
  }, 200, { "Cache-Control": "private, max-age=30" });
}
