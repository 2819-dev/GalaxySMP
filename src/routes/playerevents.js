// Player events: concerts, parties, shows and meetups that players (or their businesses) host, with tickets paid by card.
//   * Anyone with a linked Minecraft account can host up to MAX_UPCOMING upcoming events, as themselves or as a business
//     they run (a business needs a bank account to sell tickets). Free events still give out tickets (a guest list).
//   * Tickets are paid by card only (the buyer's main card, or one they pick): the card's bank takes the money as for any
//     purchase. The money waits with the server until the event starts, then goes to the host's checking (or the
//     business account). If the host cancels before then, or refunds one ticket, the money goes back to the buyer's checking.
//   * One ticket per person per event; a capacity can cap how many are sold.
//   * Ticket holders get a reminder 15 minutes before; the server announces the event in game when it starts.
//   * In game (/events, GalaxyLink playerevents.py): see and buy tickets, the host sets the venue to where they stand
//     and checks guests in, and ticket holders can teleport to the venue from 15 minutes before the start until it ends.
// Lives in Community > #Events > Player events (no page of its own).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { headUrlFor } from "./heads.js";
import { notify } from "./notify.js";
import { toPlugin } from "./economy.js";
import { checkSecret } from "./plugin.js";
import { isStaff, dollars, num, myPlayer, needPlayer, gamePlayer, filtered, optional, userIdsOf, cleanSpot } from "./funcommon.js";

export const KINDS = { concert: "Concert", party: "Party", show: "Show", meetup: "Meetup", sports: "Sports", market: "Market day", other: "Other" };
const MAX_UPCOMING = 3;              // upcoming events one host can have at once
const MAX_PRICE = 1_000_000;         // $10,000 a ticket
const MAX_CAPACITY = 500;
const MAX_HOURS = 12;
const MAX_DAYS_AHEAD = 60;
const GO_EARLY_MIN = 15;             // ticket holders can teleport to the venue this long before the start
const URL = (id) => `/community#events/player${id ? `/${id}` : ""}`;

const code = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");

function eventOut(e, { me = null, ticket = null, staff = false } = {}) {
  const now = Date.now();
  const starts = new Date(e.starts_at).getTime(), ends = new Date(e.ends_at).getTime();
  const sold = num(e.sold);
  const mine = Boolean(me && e.host_xuid === me);
  return {
    id: Number(e.id), title: e.title, about: e.about, kind: e.kind, kindName: KINDS[e.kind] || "Event", place: e.place, hasSpot: Boolean(e.spot),
    startsAt: e.starts_at, endsAt: e.ends_at, live: e.status === "scheduled" && starts <= now && now < ends, over: now >= ends,
    status: e.status, cancelNote: e.cancel_note || "",
    capacity: e.capacity, sold, soldOut: e.capacity > 0 && sold >= e.capacity, price: num(e.price_cents),
    host: { xuid: e.host_xuid, name: e.host_name, head: headUrlFor({ xuid: e.host_xuid, head_at: e.head_at, gamerpic_at: e.gamerpic_at }) },
    company: e.company_id ? { id: Number(e.company_id), name: e.company_name } : null,
    mine, canManage: mine || staff,
    ticket: ticket ? { code: ticket.code, checkedIn: Boolean(ticket.checked_in_at), paid: num(ticket.price_cents), card: ticket.card_label } : null,
  };
}


// ---------- paying ----------
// Takes a ticket's price from one of the buyer's cards (their main card unless they pick one). Returns the card row.
async function chargeCard(sql, xuid, cardId, cents, merchant, ref) {
  const { cardsOf, spendOf, applyCharge } = await import("./banks.js");
  const { playerAccounts } = await import("./bank.js");
  const cards = await cardsOf(sql, xuid);
  if (!cards.length) throw new HttpError(409, "Tickets are paid by card, and you don't have one yet. Get one in #Bank (or /bank in game).");
  const c = cardId ? cards.find((r) => Number(r.id) === Math.floor(Number(cardId))) : cards[0];
  if (!c) throw new HttpError(404, "That isn't one of your cards.");
  if (c.frozen) throw new HttpError(409, `Your ${c.label} ••${c.last4} is frozen. Unfreeze it in #Bank, or pick another card.`);
  const { checking } = await playerAccounts(sql, xuid);
  if (spendOf(c, num(checking.balance_cents)) < cents) throw new HttpError(409, `Your ${c.label} ••${c.last4} can't cover ${dollars(cents)} right now. Pick another card, or add money in #Bank.`);
  const done = await applyCharge(sql, xuid, c.last4, cents, merchant, ref);
  if (!done) throw new HttpError(409, "The card payment didn't go through. Nothing was charged.");
  return c;
}

// Gives a ticket's money back to the buyer's checking (only before it was paid to the host).
async function refundTicket(env, sql, t, title, why) {
  const [r] = await sql`UPDATE event_tickets SET status = 'refunded' WHERE id = ${Number(t.id)} AND status = 'valid' AND paid_out_at IS NULL RETURNING id, xuid, price_cents`;
  if (!r) return false;
  if (num(r.price_cents) > 0) {
    const { playerAccounts, credit } = await import("./bank.js");
    const { checking } = await playerAccounts(sql, r.xuid);
    await credit(sql, Number(checking.id), num(r.price_cents), "refund", `Ticket refund: ${title}`, `ticket-refund-${r.id}`);
  }
  const ids = await userIdsOf(sql, [r.xuid]);
  if (ids.length) await notify(env, ids, "events", { title: `Ticket refunded: ${title}`, body: `${why}${num(r.price_cents) ? ` ${dollars(num(r.price_cents))} is back in your checking.` : ""}`, url: URL(), tag: `pev-${t.event_id}` }).catch(() => {});
  return true;
}

// Pays the host for every ticket of events that have started (into their checking, or the business account).
async function payHosts(env, sql) {
  const { playerAccounts, credit, companyIncome } = await import("./bank.js");
  const due = await sql`SELECT t.id, t.price_cents, e.id AS event_id, e.title, e.host_xuid, e.company_id FROM event_tickets t JOIN player_events e ON e.id = t.event_id
                         WHERE t.status = 'valid' AND t.paid_out_at IS NULL AND e.status = 'scheduled' AND e.starts_at <= now() LIMIT 300`;
  for (const t of due) {
    const [claimed] = await sql`UPDATE event_tickets SET paid_out_at = now() WHERE id = ${Number(t.id)} AND paid_out_at IS NULL AND status = 'valid' RETURNING id`;
    if (!claimed || num(t.price_cents) <= 0) continue;
    const memo = `Ticket sale: ${t.title}`.slice(0, 140);
    const ref = `ticket-sale-${t.id}`;
    try {
      if (t.company_id && (await companyIncome(env, sql, Number(t.company_id), num(t.price_cents), "tickets", memo, ref))) continue;
      const { checking } = await playerAccounts(sql, t.host_xuid);
      await credit(sql, Number(checking.id), num(t.price_cents), "tickets", memo, ref);
    } catch (e) {
      console.error("ticket payout failed", e);
      await sql`UPDATE event_tickets SET paid_out_at = NULL WHERE id = ${Number(t.id)}`.catch(() => {});
    }
  }
}

// Every 5 minutes: reminders, in-game announcements and paying hosts.
export async function tick(env) {
  const sql = getDb(env);
  const soon = await sql`UPDATE player_events SET reminded = true WHERE status = 'scheduled' AND NOT reminded AND starts_at <= now() + interval '15 minutes' AND starts_at > now() - interval '10 minutes'
                          RETURNING id, title, place, starts_at`;
  for (const e of soon) {
    const xs = (await sql`SELECT xuid FROM event_tickets WHERE event_id = ${e.id} AND status = 'valid'`).map((r) => r.xuid);
    const ids = await userIdsOf(sql, xs);
    const mins = Math.max(0, Math.round((new Date(e.starts_at) - Date.now()) / 60000));
    if (ids.length) await notify(env, ids, "events", { title: mins ? `${e.title} starts in ${mins} minutes` : `${e.title} is starting`, body: e.place ? `Where: ${e.place}. In game: /events > Go to the venue.` : "In game: /events > Go to the venue.", url: URL(e.id), tag: `pev-${e.id}`, urgent: true }).catch(() => {});
  }
  const starting = await sql`SELECT id, title, place, host_name, company_name FROM player_events WHERE status = 'scheduled' AND NOT announced AND starts_at <= now() AND ends_at > now()`;
  for (const e of starting) {
    let sent = false;
    try { sent = await toPlugin(env, { type: "announce", text: `${e.company_name || e.host_name} presents: ${e.title} is starting now${e.place ? ` (${e.place})` : ""}. Ticket holders: /events`, by: "Events" }); } catch { /* offline */ }
    if (sent) await sql`UPDATE player_events SET announced = true WHERE id = ${e.id}`;
  }
  await payHosts(env, sql);
}

// ---------- reading ----------
async function cardsFor(sql, xuid) {
  if (!xuid) return [];
  const { cardsOf, spendOf } = await import("./banks.js");
  const { playerAccounts } = await import("./bank.js");
  const rows = await cardsOf(sql, xuid);
  if (!rows.length) return [];
  const { checking } = await playerAccounts(sql, xuid);
  return rows.map((c) => ({ id: Number(c.id), label: c.label, last4: c.last4, primary: c.is_primary, frozen: c.frozen, available: c.frozen ? 0 : spendOf(c, num(checking.balance_cents)) }));
}
async function companiesFor(sql, xuid) {
  if (!xuid) return [];
  const rows = await sql`SELECT c.id, c.name FROM companies c WHERE c.status = 'active' AND c.institution IS NULL AND (c.owner_xuid = ${xuid}
                           OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid} AND m.role = 'cofounder')) ORDER BY c.name`;
  return rows.map((c) => ({ id: Number(c.id), name: c.name }));
}

async function listFor(sql, xuid, staff) {
  const rows = await sql`SELECT e.*, p.head_at, p.gamerpic_at, (SELECT count(*)::int FROM event_tickets t WHERE t.event_id = e.id AND t.status = 'valid') AS sold FROM player_events e LEFT JOIN players p ON p.xuid = e.host_xuid
                          WHERE (e.status = 'scheduled' AND e.ends_at > now()) OR (e.host_xuid = ${xuid || ""} AND e.ends_at > now() - interval '7 days')
                             OR (e.status = 'cancelled' AND e.starts_at > now() AND EXISTS (SELECT 1 FROM event_tickets t WHERE t.event_id = e.id AND t.xuid = ${xuid || ""}))
                          ORDER BY e.starts_at LIMIT 100`;
  const tickets = xuid ? await sql`SELECT * FROM event_tickets WHERE xuid = ${xuid} AND status = 'valid' AND event_id = ANY(${rows.map((r) => Number(r.id))}::bigint[])` : [];
  const byEvent = new Map(tickets.map((t) => [Number(t.event_id), t]));
  return rows.map((e) => eventOut(e, { me: xuid, ticket: byEvent.get(Number(e.id)), staff }));
}

// GET /api/player-events
export async function list(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const staff = isStaff(user);
  const [events, cards, companies, past] = await Promise.all([
    listFor(sql, me?.xuid, staff), cardsFor(sql, me?.xuid), companiesFor(sql, me?.xuid),
    sql`SELECT e.id, e.title, e.kind, e.host_name, e.company_name, e.starts_at, (SELECT count(*)::int FROM event_tickets t WHERE t.event_id = e.id AND t.status = 'valid') AS sold
          FROM player_events e WHERE e.status = 'scheduled' AND e.ends_at <= now() ORDER BY e.starts_at DESC LIMIT 12`,
  ]);
  return json({
    ok: true, kinds: KINDS,
    me: { linked: Boolean(me), name: me?.name || null, staff, cards, companies, maxUpcoming: MAX_UPCOMING },
    events,
    past: past.map((e) => ({ id: Number(e.id), title: e.title, kindName: KINDS[e.kind] || "Event", host: e.company_name || e.host_name, startsAt: e.starts_at, sold: num(e.sold) })),
    limits: { price: MAX_PRICE, capacity: MAX_CAPACITY, hours: MAX_HOURS, days: MAX_DAYS_AHEAD },
  }, 200, { "Cache-Control": "no-store" });
}

// GET /api/player-events/:id   (the host and staff also get the guest list)
export async function detail(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const me = await myPlayer(sql, user);
  const staff = isStaff(user);
  const [e] = await sql`SELECT e.*, p.head_at, p.gamerpic_at, (SELECT count(*)::int FROM event_tickets t WHERE t.event_id = e.id AND t.status = 'valid') AS sold FROM player_events e LEFT JOIN players p ON p.xuid = e.host_xuid WHERE e.id = ${Number(params.id) || 0}`;
  if (!e) throw new HttpError(404, "That event doesn't exist.");
  const [ticket] = me ? await sql`SELECT * FROM event_tickets WHERE event_id = ${e.id} AND xuid = ${me.xuid} AND status = 'valid'` : [];
  const out = eventOut(e, { me: me?.xuid, ticket, staff });
  let guests = null;
  if (out.canManage) {
    guests = (await sql`SELECT t.id, t.name, t.code, t.price_cents, t.checked_in_at, t.paid_out_at, t.created_at FROM event_tickets t WHERE t.event_id = ${e.id} AND t.status = 'valid' ORDER BY t.name`)
      .map((t) => ({ id: Number(t.id), name: t.name, code: t.code, paid: num(t.price_cents), checkedIn: Boolean(t.checked_in_at), paidOut: Boolean(t.paid_out_at), at: t.created_at }));
  }
  return json({ ok: true, event: out, guests, earned: guests ? guests.reduce((s, g) => s + g.paid, 0) : null }, 200, { "Cache-Control": "no-store" });
}

// ---------- doing ----------
async function cleanEvent(sql, b, e = null) {
  const title = (await filtered(sql, String(b.title ?? e?.title ?? "").replace(/\s+/g, " ").trim(), 70, "event's name"));
  if (title.length < 3) throw new HttpError(400, "Give the event a name (at least 3 characters).");
  const about = await optional(sql, b.about ?? e?.about, 1000, "details");
  const place = await optional(sql, String(b.place ?? e?.place ?? "").replace(/\s+/g, " "), 80, "place");
  const kind = KINDS[b.kind] ? b.kind : (e?.kind || "concert");
  const starts = new Date(b.startsAt ?? e?.starts_at);
  const ends = new Date(b.endsAt ?? e?.ends_at);
  if (Number.isNaN(starts.getTime())) throw new HttpError(400, "Choose when the event starts.");
  if (Number.isNaN(ends.getTime()) || ends <= starts) throw new HttpError(400, "Choose when it ends (after it starts).");
  if (ends - starts > MAX_HOURS * 3600e3) throw new HttpError(400, `An event can last up to ${MAX_HOURS} hours.`);
  if (!e && starts < Date.now() + 10 * 60e3) throw new HttpError(400, "Start it at least 10 minutes from now, so people can get tickets.");
  if (starts > Date.now() + MAX_DAYS_AHEAD * 86400e3) throw new HttpError(400, `Events can be planned up to ${MAX_DAYS_AHEAD} days ahead.`);
  const capacity = Math.round(Number(b.capacity ?? e?.capacity ?? 0));
  if (!(capacity >= 0 && capacity <= MAX_CAPACITY)) throw new HttpError(400, `Pick a capacity up to ${MAX_CAPACITY} (or 0 for no limit).`);
  const price = Math.round(Number(b.price ?? e?.price_cents ?? 0));
  if (!(price >= 0 && price <= MAX_PRICE)) throw new HttpError(400, `A ticket can cost up to ${dollars(MAX_PRICE)}.`);
  return { title, about, place, kind, starts, ends, capacity, price };
}

// Buying a ticket (website or game). Returns the ticket.
async function buy(env, sql, who, eventId, cardId) {
  const [e] = await sql`SELECT * FROM player_events WHERE id = ${Math.floor(Number(eventId) || 0)}`;
  if (!e || e.status !== "scheduled") throw new HttpError(404, "That event isn't happening.");
  if (new Date(e.ends_at) <= new Date()) throw new HttpError(409, "That event is over.");
  if (e.host_xuid === who.xuid) throw new HttpError(400, "You're hosting it: you don't need a ticket.");
  const [had] = await sql`SELECT * FROM event_tickets WHERE event_id = ${e.id} AND xuid = ${who.xuid}`;
  if (had?.status === "valid") throw new HttpError(409, "You already have a ticket.");
  if (had) await sql`DELETE FROM event_tickets WHERE id = ${had.id} AND status = 'refunded'`;
  const price = num(e.price_cents);
  if (price > 0 && e.company_id) {
    const { companyBank } = await import("./bank.js");
    if (!(await companyBank(sql, Number(e.company_id))).banked) throw new HttpError(409, `${e.company_name} can't sell tickets right now (it has no bank account).`);
  }
  // hold a seat first (so two people can't take the last one), then charge the card
  const [t] = await sql`INSERT INTO event_tickets (event_id, xuid, name, price_cents, code)
                         SELECT ${e.id}, ${who.xuid}, ${who.name}, ${price}::bigint, ${code()}
                          WHERE ${e.capacity}::int = 0 OR (SELECT count(*) FROM event_tickets WHERE event_id = ${e.id} AND status = 'valid') < ${e.capacity}::int
                         ON CONFLICT (event_id, xuid) DO NOTHING RETURNING *`;
  if (!t) throw new HttpError(409, "Sold out. Every ticket is taken.");
  if (price > 0) {
    try {
      const c = await chargeCard(sql, who.xuid, cardId, price, `Ticket: ${e.title}`.slice(0, 80), `ticket-${t.id}`);
      await sql`UPDATE event_tickets SET card_label = ${`${c.label} ••${c.last4}`} WHERE id = ${t.id}`;
      t.card_label = `${c.label} ••${c.last4}`;
    } catch (err) {
      await sql`DELETE FROM event_tickets WHERE id = ${t.id}`;
      throw err;
    }
  }
  const hostIds = await userIdsOf(sql, [e.host_xuid]);
  if (hostIds.length) await notify(env, hostIds, "events", { title: `Ticket sold: ${e.title}`, body: `${who.name} got a ticket${price ? ` (${dollars(price)})` : ""}.`, url: URL(e.id), tag: `pev-sold-${e.id}` }).catch(() => {});
  return { event: e, ticket: t };
}

async function cancelEvent(env, sql, e, note) {
  if (new Date(e.starts_at) <= new Date()) throw new HttpError(409, "It has already started, so it can't be cancelled (the host has been paid).");
  await sql`UPDATE player_events SET status = 'cancelled', cancel_note = ${note}, updated_at = now() WHERE id = ${e.id}`;
  const tickets = await sql`SELECT * FROM event_tickets WHERE event_id = ${e.id} AND status = 'valid'`;
  for (const t of tickets) await refundTicket(env, sql, t, e.title, `${e.title} was cancelled${note ? `: ${note}` : "."}`);
  return tickets.length;
}

async function checkIn(sql, e, ticketId, xuid) {
  const [t] = ticketId
    ? await sql`UPDATE event_tickets SET checked_in_at = coalesce(checked_in_at, now()) WHERE id = ${Math.floor(Number(ticketId) || 0)} AND event_id = ${e.id} AND status = 'valid' RETURNING name`
    : await sql`UPDATE event_tickets SET checked_in_at = coalesce(checked_in_at, now()) WHERE xuid = ${String(xuid || "")} AND event_id = ${e.id} AND status = 'valid' RETURNING name`;
  if (!t) throw new HttpError(404, "No ticket like that for this event.");
  return t.name;
}

// POST /api/player-events { action, id?, ... }
//   create | edit (title, about, kind, place, startsAt, endsAt, capacity, price in cents, company), cancel (note),
//   buy (card), refund (ticket: the host refunds one ticket), checkin (ticket)
export async function act(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "AUTH_LIMITER", `pevents:${user.id}`);
  const sql = getDb(env);
  const b = await readJson(request);
  const staff = isStaff(user);
  const me = await needPlayer(sql, user, "so you can use tickets in game");
  const action = String(b.action || "");
  const [e] = b.id ? await sql`SELECT * FROM player_events WHERE id = ${Math.floor(Number(b.id) || 0)}` : [];
  const needEvent = () => { if (!e) throw new HttpError(404, "That event doesn't exist."); };
  const needHost = () => { needEvent(); if (e.host_xuid !== me.xuid && !staff) throw new HttpError(403, "Only the host can do that."); };

  if (action === "create") {
    if (user.muted_until && new Date(user.muted_until) > new Date()) throw new HttpError(403, "You're muted right now.");
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM player_events WHERE host_xuid = ${me.xuid} AND status = 'scheduled' AND ends_at > now()`;
    if (n >= MAX_UPCOMING && !staff) throw new HttpError(409, `You can have ${MAX_UPCOMING} upcoming events at once.`);
    const v = await cleanEvent(sql, b);
    let company = null;
    if (b.company) {
      const { runsCompany, assertBanked } = await import("./bank.js");
      company = await runsCompany(sql, { xuid: me.xuid }, b.company);
      if (v.price > 0) await assertBanked(sql, company.id, company.name);
    }
    const [row] = await sql`INSERT INTO player_events (host_xuid, host_name, company_id, company_name, title, about, kind, place, starts_at, ends_at, capacity, price_cents)
                             VALUES (${me.xuid}, ${me.name}, ${company?.id || null}, ${company?.name || null}, ${v.title}, ${v.about}, ${v.kind}, ${v.place},
                                     ${v.starts.toISOString()}, ${v.ends.toISOString()}, ${v.capacity}, ${v.price}::bigint) RETURNING id`;
    {
      const { postTimeline } = await import("./feed.js");
      await postTimeline(sql, { kind: "event", xuid: me.xuid, name: company?.name || me.name, title: `is hosting ${v.title}`, detail: `${new Date(v.starts).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} Eastern${v.price > 0 ? ` · tickets $${(v.price / 100).toLocaleString("en-US")}` : " · free"}`, icon: "calendar", dedupe: `pev:${row.id}` });
    }
    if (b.notify && staff) await notify(env, "all", "events", { title: `New event: ${v.title}`, body: `${company?.name || me.name} is hosting it. Get a ticket in #Events.`, url: URL(row.id), tag: `pev-${row.id}` }).catch(() => {});
    return json({ ok: true, id: Number(row.id), message: `${v.title} is on the calendar. Set the venue in game: stand there and open /events.` });
  }
  if (action === "edit") {
    needHost();
    if (e.status !== "scheduled") throw new HttpError(409, "That event was cancelled.");
    if (new Date(e.ends_at) <= new Date()) throw new HttpError(409, "That event is over.");
    const v = await cleanEvent(sql, b, e);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM event_tickets WHERE event_id = ${e.id} AND status = 'valid'`;
    if (n && v.price !== num(e.price_cents)) throw new HttpError(409, "Tickets are already sold, so the price can't change.");
    if (v.capacity && v.capacity < n) throw new HttpError(409, `${n} tickets are already sold: the capacity can't be lower than that.`);
    const started = new Date(e.starts_at) <= new Date();
    await sql`UPDATE player_events SET title = ${v.title}, about = ${v.about}, kind = ${v.kind}, place = ${v.place},
                starts_at = ${started ? e.starts_at : v.starts.toISOString()}, ends_at = ${v.ends.toISOString()}, capacity = ${v.capacity}, price_cents = ${v.price}::bigint,
                reminded = CASE WHEN ${started}::boolean THEN reminded ELSE false END, updated_at = now() WHERE id = ${e.id}`;
    if (!started && new Date(e.starts_at).getTime() !== v.starts.getTime() && n) {
      const ids = await userIdsOf(sql, (await sql`SELECT xuid FROM event_tickets WHERE event_id = ${e.id} AND status = 'valid'`).map((r) => r.xuid));
      if (ids.length) await notify(env, ids, "events", { title: `${v.title} has a new time`, body: "The host moved it. Your ticket still works.", url: URL(e.id), tag: `pev-${e.id}` }).catch(() => {});
    }
    return json({ ok: true, message: "Saved." });
  }
  if (action === "cancel") {
    needHost();
    if (e.status !== "scheduled") throw new HttpError(409, "It's already cancelled.");
    const note = await optional(sql, b.note, 200, "reason");
    const n = await cancelEvent(env, sql, e, note);
    return json({ ok: true, message: n ? `Cancelled. ${n} ticket${n === 1 ? " was" : "s were"} refunded.` : "Cancelled." });
  }
  if (action === "buy") {
    needEvent();
    const { ticket } = await buy(env, sql, me, e.id, b.card);
    return json({ ok: true, message: num(ticket.price_cents) ? `You're going! ${dollars(num(ticket.price_cents))} was paid with ${ticket.card_label}. Ticket ${ticket.code}.` : `You're on the guest list. Ticket ${ticket.code}.` });
  }
  if (action === "refund") {
    needHost();
    const [t] = await sql`SELECT * FROM event_tickets WHERE id = ${Math.floor(Number(b.ticket) || 0)} AND event_id = ${e.id} AND status = 'valid'`;
    if (!t) throw new HttpError(404, "That ticket doesn't exist.");
    if (!(await refundTicket(env, sql, t, e.title, `The host refunded your ticket to ${e.title}.`))) throw new HttpError(409, "The event has started, so the money is already with the host.");
    return json({ ok: true, message: `${t.name}'s ticket is refunded.` });
  }
  if (action === "checkin") {
    needHost();
    const name = await checkIn(sql, e, b.ticket);
    return json({ ok: true, message: `${name} is checked in.` });
  }
  throw new HttpError(400, "Unknown action.");
}

// ---------- the game (/events) ----------
// POST /api/plugin/events { action, xuid, name, ... }
//   list, buy (eventId), spot (eventId, spot: set the venue to where the host stands), guests (eventId), checkin (eventId, guest xuid)
export async function plugin(request, env) {
  await checkSecret(request, env);
  const sql = getDb(env);
  const b = await readJson(request);
  const who = await gamePlayer(sql, b);
  const action = String(b.action || "list");
  const evOf = async () => {
    const [e] = await sql`SELECT * FROM player_events WHERE id = ${Math.floor(Number(b.eventId) || 0)}`;
    if (!e) throw new HttpError(404, "That event doesn't exist.");
    return e;
  };
  const hostOnly = (e) => { if (e.host_xuid !== who.xuid && !b.op) throw new HttpError(403, "Only the host can do that."); };
  if (action === "buy") {
    const { ticket, event } = await buy(env, sql, who, b.eventId, null);
    return json({ ok: true, message: num(ticket.price_cents) ? `Ticket ${ticket.code} for ${event.title}: ${dollars(num(ticket.price_cents))} paid with ${ticket.card_label}.` : `You're on the guest list for ${event.title}. Ticket ${ticket.code}.` });
  }
  if (action === "spot") {
    const e = await evOf();
    hostOnly(e);
    const spot = cleanSpot(b.spot);
    if (!spot) throw new HttpError(400, "That place can't be used.");
    await sql`UPDATE player_events SET spot = ${JSON.stringify(spot)}::jsonb, updated_at = now() WHERE id = ${e.id}`;
    return json({ ok: true, message: `The venue for ${e.title} is where you're standing. Ticket holders can teleport here from ${GO_EARLY_MIN} minutes before it starts.` });
  }
  if (action === "guests") {
    const e = await evOf();
    hostOnly(e);
    const rows = await sql`SELECT xuid, name, checked_in_at FROM event_tickets WHERE event_id = ${e.id} AND status = 'valid' ORDER BY name LIMIT 200`;
    return json({ ok: true, guests: rows.map((r) => ({ xuid: r.xuid, name: r.name, checkedIn: Boolean(r.checked_in_at) })) });
  }
  if (action === "checkin") {
    const e = await evOf();
    hostOnly(e);
    const name = await checkIn(sql, e, null, b.guest);
    return json({ ok: true, message: `${name} is checked in.` });
  }
  const events = await listFor(sql, who.xuid, false);
  const now = Date.now();
  const [{ cards } = { cards: 0 }] = await sql`SELECT count(*)::int AS cards FROM bank_cards WHERE xuid = ${who.xuid} AND closed_at IS NULL`;
  const spots = new Map((await sql`SELECT id, spot FROM player_events WHERE id = ANY(${events.map((e) => e.id)}::bigint[]) AND spot IS NOT NULL`).map((r) => [Number(r.id), r.spot]));
  return json({
    ok: true, hasCard: num(cards) > 0,
    events: events.filter((e) => e.status === "scheduled").slice(0, 40).map((e) => {
      const s = new Date(e.startsAt).getTime(), end = new Date(e.endsAt).getTime();
      const canGo = Boolean(spots.get(e.id)) && (e.ticket || e.mine) && now >= s - GO_EARLY_MIN * 60e3 && now < end;
      return { id: e.id, title: e.title, about: e.about, kind: e.kindName, place: e.place, host: e.company?.name || e.host.name, start: Math.floor(s / 1000), end: Math.floor(end / 1000),
        price: e.price, capacity: e.capacity, sold: e.sold, soldOut: e.soldOut, live: e.live, mine: e.mine, ticket: e.ticket, spot: canGo ? spots.get(e.id) : null, hasSpot: e.hasSpot };
    }),
  });
}

export const routes = [
  ["GET", "/api/player-events", list],
  ["GET", "/api/player-events/:id", detail],
  ["POST", "/api/player-events", act],
  ["POST", "/api/plugin/events", plugin],
];
