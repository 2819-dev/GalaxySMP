// Trust levels. A new account starts at Level 1 ("New"): it can chat in the community, but it can't start a DM with a
// stranger and it can only have a few friend requests waiting. It becomes Level 2 ("Member") on its own after a few hours of
// play, once the account is a day old and has a clean record (no mute, ban or warning in the last 14 days).
// Staff, the owner and Galaxy+ / Galaxy Pro+ members are always Level 2. Links and pictures have their own rules (rank or plan).
import { permsOfUser, ALL_PERMS } from "./perms.js";

export const TRUST = {
  hours: 3,          // hours played in game
  ageHours: 24,      // how old the account must be
  cleanDays: 14,     // no staff action against the account in this many days
  maxRequestsNew: 5, // friend requests a Level 1 account may have waiting at once
};

const PUNISH_KINDS = ["warn", "mute", "kick", "ban"];
const STAFF_ACTIONS = ["user.mute", "user.ban", "voice.mute", "voice.kick"];

// Pure rule, so it can be tested without a database. `facts` come from loadFacts().
export function evaluate(facts, rules = TRUST) {
  const have = Math.max(0, Number(facts.playtimeS || 0)) / 3600;
  const ageH = Math.max(0, Number(facts.ageHours || 0));
  const clean = !facts.recentAction && !facts.mutedNow && !facts.banned;
  const hoursOk = have >= rules.hours;
  const ageOk = ageH >= rules.ageHours;
  const earned = hoursOk && ageOk && clean;
  const via = facts.owner || facts.staff ? "staff" : facts.plan === "plus" || facts.plan === "pro" ? "plan" : earned ? "earned" : null;
  const level = via ? 2 : 1;
  let next = "";
  if (!via) {
    const todo = [];
    if (!hoursOk) todo.push(`play ${Math.max(0.1, Math.round((rules.hours - have) * 10) / 10)} more hour${rules.hours - have > 1 ? "s" : ""}`);
    if (!ageOk) todo.push(`wait ${Math.max(1, Math.ceil(rules.ageHours - ageH))} more hour${rules.ageHours - ageH > 1 ? "s" : ""} (accounts are checked after a day)`);
    if (!clean) todo.push(`stay out of trouble for ${rules.cleanDays} days after a warning or mute`);
    next = todo.join(", ");
  }
  return {
    level, via, name: level >= 2 ? "Member" : "New",
    hours: { have: Math.round(have * 10) / 10, need: rules.hours, ok: hoursOk },
    age: { ok: ageOk, needHours: rules.ageHours },
    clean: { ok: clean, days: rules.cleanDays },
    next,
  };
}

async function loadFacts(env, sql, userId) {
  const [u] = await sql`
    SELECT u.id, u.created_at, u.banned, u.muted_until, p.xuid, coalesce(p.playtime_s, 0) AS playtime_s,
           (SELECT s.plan FROM subscriptions s WHERE s.xuid = p.xuid AND (s.expires_at IS NULL OR s.expires_at > now()) LIMIT 1) AS plan
      FROM users u LEFT JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${userId}`;
  if (!u) return null;
  const perms = await permsOfUser(env, sql, userId).catch(() => []);
  const days = TRUST.cleanDays;
  const [a] = await sql`SELECT 1 AS x FROM audit_log WHERE target_user_id = ${userId} AND action = ANY(${STAFF_ACTIONS})
                          AND created_at > now() - make_interval(days => ${days}) LIMIT 1`;
  const [g] = u.xuid ? await sql`SELECT 1 AS x FROM game_punishments WHERE xuid = ${u.xuid} AND kind = ANY(${PUNISH_KINDS})
                                   AND created_at > now() - make_interval(days => ${days}) LIMIT 1` : [];
  return {
    playtimeS: Number(u.playtime_s), ageHours: (Date.now() - new Date(u.created_at).getTime()) / 3600e3, plan: u.plan || null,
    banned: Boolean(u.banned), mutedNow: Boolean(u.muted_until && new Date(u.muted_until) > new Date()), recentAction: Boolean(a || g),
    staff: perms.includes("mod_panel") || perms.includes("admin_panel") || perms.includes("staff_chat"),
    owner: perms.length >= ALL_PERMS.length,   // the owner holds every permission
  };
}

export async function trustFor(env, sql, userId) {
  const facts = await loadFacts(env, sql, userId);
  return facts ? evaluate(facts) : evaluate({});
}

const friendly = (t) => `To keep everyone safe, new accounts can message friends and staff, and reply to people who message them first. ` +
  `You'll be able to message anyone once you ${t.next || "have played a little longer"}. Your progress is in Account > Privacy.`;

// Throws a friendly error if `from` may not start (or keep up) a DM with `to`.
export async function assertMayDm(env, sql, from, to, HttpError) {
  const t = await trustFor(env, sql, from.id);
  if (t.level >= 2) return t;
  const [x, y] = Number(from.id) < Number(to.id) ? [Number(from.id), Number(to.id)] : [Number(to.id), Number(from.id)];
  const [friend] = await sql`SELECT 1 AS x FROM friends WHERE a = ${x} AND b = ${y} AND status = 'accepted'`;
  if (friend) return t;
  const [theyWroteFirst] = await sql`SELECT 1 AS x FROM dm_threads th JOIN dm_messages m ON m.thread_id = th.id
                                      WHERE th.user_a = ${x} AND th.user_b = ${y} AND m.sender_id = ${to.id} LIMIT 1`;
  if (theyWroteFirst) return t;
  const toPerms = await permsOfUser(env, sql, to.id).catch(() => []);
  if (toPerms.includes("mod_panel") || toPerms.includes("admin_panel") || toPerms.includes("staff_chat") || toPerms.length >= ALL_PERMS.length) return t;
  throw new HttpError(403, friendly(t));
}

// Throws if a Level 1 account already has its limit of friend requests waiting.
export async function assertMayRequest(env, sql, me, HttpError) {
  const t = await trustFor(env, sql, me.id);
  if (t.level >= 2) return t;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM friends WHERE requested_by = ${me.id} AND status = 'pending'`;
  if (n >= TRUST.maxRequestsNew) {
    throw new HttpError(429, `New accounts can have up to ${TRUST.maxRequestsNew} friend requests waiting. Wait for answers, or keep playing: you'll unlock more once you ${t.next || "have played a little longer"}.`);
  }
  return t;
}
