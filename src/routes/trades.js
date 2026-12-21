// Player trades (galaxymc.us/trades). The seller must be online in game: the plugin takes the item from
// their inventory and holds it. The buyer accepts (pays) or declines here or with /trade in game.
// Open offers expire after 24 hours and the item goes back. The plugin does the item and money moves;
// this keeps the list and sends the notifications.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { voiceStub } from "./voice.js";
import { notify } from "./notify.js";

const MAX_OPEN = 5;
const MAX_PRICE_CENTS = 100_000_000_000; // $1B

async function ask(env, msg) {
  return voiceStub(env).fetch("https://voice/internal/ask", { method: "POST", body: JSON.stringify({ type: "trade", ...msg }) }).then((r) => r.json());
}

async function me(request, env, sql) {
  const user = await requireUser(request, env);
  const [p] = await sql`SELECT p.xuid, p.gamertag FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  if (!p) throw new HttpError(400, "Link your Minecraft account first (Account > Link), so we know which player you are.");
  return { user, xuid: p.xuid, name: p.gamertag };
}

const out = (t, myXuid) => ({
  id: Number(t.id), label: t.label, amount: t.amount, enchants: t.enchants || [], price: Number(t.price_cents), note: t.note || "",
  offer: Number(t.offer_cents || 0), want: t.want_id && t.want_amount ? { id: t.want_id, amount: Number(t.want_amount), label: t.want_label || prettyId(t.want_id) } : null,
  status: t.status, createdAt: t.created_at, decidedAt: t.decided_at, expiresAt: new Date(new Date(t.created_at).getTime() + 864e5).toISOString(),
  seller: t.seller_name, buyer: t.buyer_name, incoming: t.buyer_xuid === myXuid,
});

// GET /api/trades
export async function listTrades(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const rows = await sql`
    SELECT t.*, sp.gamertag AS seller_name, bp.gamertag AS buyer_name FROM trades t
      JOIN players sp ON sp.xuid = t.seller_xuid JOIN players bp ON bp.xuid = t.buyer_xuid
     WHERE (t.seller_xuid = ${who.xuid} OR t.buyer_xuid = ${who.xuid}) AND t.status <> 'creating'
     ORDER BY (t.status = 'pending') DESC, t.id DESC LIMIT 60`;
  return json({ ok: true, me: who.name, trades: rows.map((t) => out(t, who.xuid)) });
}

// GET /api/trades/inventory: the seller's inventory, live from the server
export async function inventory(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  await rateLimit(env, "POLL_LIMITER", `tinv:${who.user.id}`);
  const a = await ask(env, { op: "inventory", xuid: who.xuid });
  if (!a.ok) throw new HttpError(409, a.message || "You need to be online in Minecraft to offer an item.");
  return json({ ok: true, items: a.items || [] });
}

// minecraft:diamond_sword -> Diamond Sword
export const prettyId = (id) => String(id).split(":").pop().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const dollars = (c) => `$${(Number(c) / 100).toLocaleString("en-US")}`;
// "16x Diamond + $500" (what the person offering gives) and "$500 + 8x Emerald" (what they ask for back)
export function gives(t) {
  const parts = [];
  if (Number(t.amount) > 0 && t.label) parts.push(`${t.amount}x ${t.label}`);
  if (Number(t.offer_cents) > 0) parts.push(dollars(t.offer_cents));
  return parts.join(" + ") || "nothing";
}
export function wants(t) {
  const parts = [];
  if (Number(t.price_cents) > 0) parts.push(dollars(t.price_cents));
  if (t.want_id && Number(t.want_amount) > 0) parts.push(`${t.want_amount}x ${t.want_label || prettyId(t.want_id)}`);
  return parts.join(" + ") || "nothing (a gift)";
}

// POST /api/trades { buyer, slot (or null for money only), expectId, expectAmount, price (cents, may be 0), offer (cents), wantId, wantAmount, note }
export async function createTrade(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (who.user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "AUTH_LIMITER", `trade:${who.user.id}`);
  const body = await readJson(request);
  const hasItem = body.slot !== null && body.slot !== undefined && body.slot !== "";
  const price = Math.round(Number(body.price) || 0);
  const offer = Math.round(Number(body.offer) || 0);
  if (!Number.isFinite(price) || price < 0 || price > MAX_PRICE_CENTS || (price > 0 && price < 100)) throw new HttpError(400, "Choose a price from $1 to $1B, or leave it empty.");
  if (!Number.isFinite(offer) || offer < 0 || offer > MAX_PRICE_CENTS || (offer > 0 && offer < 100)) throw new HttpError(400, "Money you offer must be from $1 to $1B.");
  let wantId = String(body.wantId || "").trim().toLowerCase().replace(/\s+/g, "_");
  const wantAmount = Math.floor(Number(body.wantAmount) || 0);
  if (wantId) {
    if (!wantId.includes(":")) wantId = `minecraft:${wantId}`;
    if (!/^[a-z0-9_.]+:[a-z0-9_./]+$/.test(wantId) || wantId.length > 64) throw new HttpError(400, "That item name doesn't look right. Use the item's name, like diamond or oak_log.");
    if (wantAmount < 1 || wantAmount > 2304) throw new HttpError(400, "Ask for 1 to 2,304 of the item.");
  }
  if (!hasItem && !offer) throw new HttpError(400, "Offer an item from your inventory, some money, or both.");
  if (!hasItem && !wantId && !price) throw new HttpError(400, "Offering only money as a gift? Use a bank transfer instead, or ask for an item back.");
  const note = String(body.note || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const [buyer] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${String(body.buyer || "").replace(/^\./, "").trim()})`;
  if (!buyer) throw new HttpError(404, "There's no player with that name. They need to have joined the server.");
  if (buyer.xuid === who.xuid) throw new HttpError(400, "You can't trade with yourself.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM trades WHERE seller_xuid = ${who.xuid} AND status = 'pending'`;
  if (n >= MAX_OPEN) throw new HttpError(429, `You can have up to ${MAX_OPEN} open offers. Cancel one or wait for an answer.`);
  const wantLabel = wantId ? prettyId(wantId).slice(0, 60) : "";
  const [t] = await sql`INSERT INTO trades (seller_xuid, buyer_xuid, label, amount, item_id, price_cents, note, status, offer_cents, want_id, want_amount, want_label)
                        VALUES (${who.xuid}, ${buyer.xuid}, '', ${hasItem ? Number(body.expectAmount) || 1 : 0}, ${hasItem ? String(body.expectId || "") : ""}, ${price}, ${note}, 'creating',
                                ${offer}, ${wantId || null}, ${wantId ? wantAmount : 0}, ${wantLabel}) RETURNING id`;
  const extras = offer > 0 || Boolean(wantId) || !hasItem || price === 0;
  const a = await ask(env, { op: extras ? "create2" : "create", id: Number(t.id), seller: who.xuid, sellerName: who.name,
    slot: hasItem ? Number(body.slot) : null, expectId: hasItem ? String(body.expectId || "") : null, expectAmount: hasItem ? Number(body.expectAmount) : null,
    buyer: buyer.xuid, buyerName: buyer.gamertag, price, offer, wantId: wantId || null, wantAmount: wantId ? wantAmount : 0 });
  if (!a.ok) {
    await sql`DELETE FROM trades WHERE id = ${t.id}`;
    const old = /unknown trade action/i.test(a.message || "");
    throw new HttpError(409, old ? "Offering money or asking for an item back needs the latest server update. It's coming soon." : a.message || "The trade couldn't be made.");
  }
  const [row] = await sql`UPDATE trades SET status = 'pending', label = ${hasItem ? String(a.label || "item").slice(0, 80) : ""},
                                enchants = ${hasItem && Array.isArray(body.enchants) ? body.enchants.map((e) => String(e).slice(0, 40)).slice(0, 10) : []}
                          WHERE id = ${t.id} RETURNING *`;
  const buyerUser = await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ${buyer.xuid}`;
  if (buyerUser.length) {
    await notify(env, [buyerUser[0].id], "trades", { title: `${who.name} offers you a trade`, body: `${gives(row)} for ${wants(row)}`, url: "/community#marketplace/trades", tag: `trade-${t.id}` });
  }
  return json({ ok: true, id: Number(t.id) });
}

const RESULT_STATUS = { accepted: "accepted", declined: "declined", cancelled: "cancelled", expired: "expired" };

async function closeTrade(env, sql, t, status, byName) {
  await sql`UPDATE trades SET status = ${status}, decided_at = now() WHERE id = ${t.id} AND status = 'pending'`;
  // tell the other person
  const otherXuid = status === "cancelled" || status === "expired" ? t.buyer_xuid : t.seller_xuid;
  const [u] = await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ${otherXuid}`;
  if (!u) return;
  const what = gives(t);
  const msg = {
    accepted: [`${byName} accepted your trade`, `You got ${wants(t)} for ${what}.`],
    declined: [`${byName} declined your trade`, `${what} is back with you.`],
    cancelled: ["A trade offer was cancelled", `${byName} cancelled the offer of ${what}.`],
    expired: ["A trade offer expired", `The offer of ${what} wasn't answered in 24 hours.`],
  }[status];
  if (msg && status !== "expired") await notify(env, [u.id], "trades", { title: msg[0], body: msg[1], url: "/community#marketplace/trades", tag: `trade-${t.id}` });
}

// POST /api/trades/:id/:action  (accept / decline: the buyer; cancel: the seller)
export async function tradeAction(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const [t] = await sql`SELECT * FROM trades WHERE id = ${Number(params.id) || 0}`;
  if (!t || t.status !== "pending") throw new HttpError(409, "This trade is no longer open.");
  const action = String(params.action);
  if ((action === "accept" || action === "decline") && t.buyer_xuid !== who.xuid) throw new HttpError(403, "This trade isn't for you.");
  if (action === "cancel" && t.seller_xuid !== who.xuid) throw new HttpError(403, "Only the person who offered it can cancel it.");
  if (!["accept", "decline", "cancel"].includes(action)) throw new HttpError(400, "Unknown action.");
  const a = await ask(env, { op: action, id: Number(t.id), by: who.xuid });
  if (!a.ok) throw new HttpError(409, a.message || "That didn't work.");
  await closeTrade(env, sql, t, { accept: "accepted", decline: "declined", cancel: "cancelled" }[action], who.name);
  return json({ ok: true, message: a.message });
}

// From the plugin: a trade was accepted, declined or cancelled in game (/trade).
export async function tradeFromGame(env, msg) {
  const status = RESULT_STATUS[msg.result];
  if (!status) return;
  const sql = getDb(env);
  const [t] = await sql`SELECT t.*, sp.gamertag AS seller_name, bp.gamertag AS buyer_name FROM trades t
                         JOIN players sp ON sp.xuid = t.seller_xuid JOIN players bp ON bp.xuid = t.buyer_xuid WHERE t.id = ${Number(msg.id) || 0}`;
  if (!t || t.status !== "pending") return;
  await closeTrade(env, sql, t, status, status === "cancelled" ? t.seller_name : t.buyer_name);
}

// Every 5 minutes: offers older than 24 hours expire (the item goes back to the seller).
export async function expireTrades(env, sql) {
  const old = await sql`SELECT * FROM trades WHERE status = 'pending' AND created_at < now() - interval '24 hours' LIMIT 20`;
  for (const t of old) {
    const a = await ask(env, { op: "expire", id: Number(t.id) });
    if (a.ok || /no longer open/i.test(a.message || "")) await closeTrade(env, sql, t, "expired", "");
  }
  await sql`DELETE FROM trades WHERE status = 'creating' AND created_at < now() - interval '1 hour'`;
}
