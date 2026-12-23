// Milestones: achievements for everything outside the game's own /achievements list (Biz, Bank, towns, clubs,
// events, trades, Community). Worked out from what's already in the database, so there's nothing to store and
// they're never out of date. Shown on player profiles (next to the in-game achievements) and in #Home.
import { getDb } from "../lib/db.js";
import { json, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";

// [id, group, name, description, icon, what it counts, target]
const DEFS = [
  ["biz_found", "Business", "Entrepreneur", "Start a company", "briefcase", "companies", 1],
  ["biz_three", "Business", "Mogul", "Own 3 companies", "briefcase", "companies", 3],
  ["biz_job", "Business", "Hired", "Work at a company", "handshake", "jobs", 1],
  ["biz_team", "Business", "Team Builder", "Have 5 people working at your companies", "users", "staff", 5],
  ["biz_shares", "Business", "Investor", "Own shares in 3 different companies", "coins", "holdings", 3],
  ["bank_open", "Bank", "Account Holder", "Open a bank account", "bank", "accounts", 1],
  ["bank_save", "Bank", "Saver", "Have $10,000 in savings", "wallet", "savings", 1_000_000],
  ["bank_rich", "Bank", "Six Figures", "Have $100,000 in the bank", "gem", "banked", 10_000_000],
  ["bank_loan", "Bank", "Debt Free", "Pay off a loan", "check", "loansPaid", 1],
  ["town_join", "Towns & clubs", "Citizen", "Join a town", "homes", "town", 1],
  ["town_mayor", "Towns & clubs", "Mayor", "Become a town mayor", "crown", "mayor", 1],
  ["club_join", "Towns & clubs", "Club Member", "Join a club", "users", "clubs", 1],
  ["club_three", "Towns & clubs", "Socialite", "Be in 3 clubs", "users", "clubs", 3],
  ["event_go", "Events", "Ticket Holder", "Get a ticket to a player event", "calendar", "tickets", 1],
  ["event_host", "Events", "Host", "Host a player event", "megaphone", "hosted", 1],
  ["league_win", "Events", "Champion", "Win a league season with your team", "trophy", "leagueWins", 1],
  ["trade_one", "Trading", "First Deal", "Complete a trade with another player", "handshake", "trades", 1],
  ["trade_ten", "Trading", "Trader", "Complete 10 trades", "handshake", "trades", 10],
  ["chat_100", "Community", "Chatty", "Send 100 messages in Community", "message", "messages", 100],
  ["chat_1k", "Community", "Regular", "Send 1,000 messages in Community", "message", "messages", 1000],
  ["friends_5", "Community", "Friendly", "Have 5 friends", "heart", "friends", 5],
  ["build_share", "Community", "Show-off", "Share a build in #Builds", "castle", "builds", 1],
  ["poll_make", "Community", "Pollster", "Post a poll", "poll", "polls", 1],
];

const zero = () => [{ n: 0 }];
const one = async (q) => Number((await q.catch(zero))[0]?.n) || 0;

// The counts for one player. userId is their website account (null if not linked).
async function counts(sql, xuid, userId) {
  const [companies, jobs, staff, holdings, accounts, savings, banked, loansPaid, town, mayor, clubs, tickets, hosted, leagueWins, trades,
    messages, friends, builds, polls] = await Promise.all([
    one(sql`SELECT count(*)::int AS n FROM companies WHERE owner_xuid = ${xuid} AND status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency'`),
    one(sql`SELECT count(*)::int AS n FROM company_employees WHERE xuid = ${xuid}`),
    one(sql`SELECT count(*)::int AS n FROM company_employees e JOIN companies c ON c.id = e.company_id WHERE c.owner_xuid = ${xuid} AND c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND e.xuid <> ${xuid}`),
    one(sql`SELECT count(*)::int AS n FROM stock_holdings h JOIN companies c ON c.id = h.company_id WHERE h.xuid = ${xuid} AND h.shares > 0 AND c.owner_xuid <> ${xuid}`),
    one(sql`SELECT count(*)::int AS n FROM bank_accounts WHERE xuid = ${xuid} AND kind IN ('checking', 'savings')`),
    one(sql`SELECT coalesce(max(balance_cents), 0)::bigint AS n FROM bank_accounts WHERE xuid = ${xuid} AND kind = 'savings'`),
    one(sql`SELECT coalesce(sum(balance_cents), 0)::bigint AS n FROM bank_accounts WHERE xuid = ${xuid} AND kind IN ('checking', 'savings')`),
    one(sql`SELECT count(*)::int AS n FROM bank_loans WHERE xuid = ${xuid} AND status = 'paid'`),
    one(sql`SELECT count(*)::int AS n FROM town_members WHERE xuid = ${xuid}`),
    one(sql`SELECT (EXISTS (SELECT 1 FROM towns WHERE mayor_xuid = ${xuid}) OR EXISTS (SELECT 1 FROM town_elections WHERE winner_xuid = ${xuid}))::int AS n`),
    one(sql`SELECT count(*)::int AS n FROM club_members WHERE xuid = ${xuid}`),
    one(sql`SELECT count(*)::int AS n FROM event_tickets WHERE xuid = ${xuid}`),
    one(sql`SELECT count(*)::int AS n FROM player_events WHERE host_xuid = ${xuid} AND status <> 'cancelled'`),
    one(sql`SELECT count(*)::int AS n FROM league_seasons s JOIN team_members m ON m.team_id = s.champion_id WHERE m.xuid = ${xuid}`),
    one(sql`SELECT count(*)::int AS n FROM trades WHERE (seller_xuid = ${xuid} OR buyer_xuid = ${xuid}) AND status = 'accepted'`),
    userId ? one(sql`SELECT count(*)::int AS n FROM (SELECT 1 FROM messages WHERE user_id = ${userId} AND coalesce(kind, '') <> 'presence' AND deleted_at IS NULL LIMIT 1000) x`) : 0,
    userId ? one(sql`SELECT count(*)::int AS n FROM friends WHERE (a = ${userId} OR b = ${userId}) AND status = 'accepted'`) : 0,
    userId ? one(sql`SELECT count(*)::int AS n FROM builds WHERE user_id = ${userId} AND deleted_at IS NULL`) : 0,
    userId ? one(sql`SELECT count(*)::int AS n FROM polls WHERE author_id = ${userId} AND deleted_at IS NULL`) : 0,
  ]);
  return { companies, jobs, staff, holdings, accounts, savings, banked, loansPaid, town, mayor, clubs, tickets, hosted, leagueWins, trades, messages, friends, builds, polls };
}

export async function milestonesFor(sql, xuid, userId) {
  const c = await counts(sql, xuid, userId);
  return DEFS.map(([id, group, name, desc, icon, key, target]) => {
    const value = Math.min(Number(c[key]) || 0, target);
    return { id, group, name, desc, icon, unlocked: value >= target, value, target, money: key === "savings" || key === "banked" };
  });
}

// GET /api/players/:name/milestones (members only, like the rest of the profile)
export async function playerMilestones(request, env, ctx, url, params) {
  await requireUser(request, env);
  const sql = getDb(env);
  const name = decodeURIComponent(String(params.name || "")).replace(/^\./, "").trim();
  const [p] = await sql`SELECT p.xuid, u.id AS user_id FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE lower(p.gamertag) = lower(${name}) LIMIT 1`;
  if (!p) throw new HttpError(404, "There's no player with that name.");
  const list = await milestonesFor(sql, p.xuid, p.user_id ? Number(p.user_id) : null);
  return json({ ok: true, milestones: list, unlocked: list.filter((m) => m.unlocked).length, total: list.length });
}
