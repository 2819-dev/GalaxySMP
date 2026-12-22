// Small checks other pages use: what a kind of company may do, whether sales are stopped, and whether a player has an ID.
// The rules and fees are in public/js/entity-math.js; filings are handled in src/routes/registry.js.
import { HttpError } from "./http.js";

// A sole proprietorship stays small: no factories, wholesale, franchises, loans, Co-Founders or shareholders.
export function notSole(c, what) {
  if (c?.entity === "sole") throw new HttpError(403, `${c.name} is a sole proprietorship, so it can't ${what}. Turn it into an LLC first (Government app > Companies).`);
}
export function salesOpen(c) {
  if (c?.sales_stopped_at) throw new HttpError(423, `${c.name} can't sell right now: it has an overdue filing. It opens again as soon as its Founder files it (Government app > Companies).`);
}
export async function salesOpenById(sql, id) {
  const [c] = await sql`SELECT name, sales_stopped_at FROM companies WHERE id = ${Number(id)}`;
  salesOpen(c);
}

// IDs are only asked for once there's a DMV desk in the game to get one at (the game server reports it: govrecords.js).
export async function idDeskOpen(sql) {
  const [r] = await sql`SELECT value FROM economy_config WHERE key = 'gov_id_desk'`;
  return Boolean(r?.value?.on);
}
export async function requireId(sql, xuid, what) {
  const [i] = await sql`SELECT status FROM gov_ids WHERE xuid = ${String(xuid)}`;
  if (i?.status === "valid") return;
  if (i) throw new HttpError(403, `Your ID was cancelled, so you can't ${what}. Talk to the DMV.`);
  if (await idDeskOpen(sql)) throw new HttpError(403, `You need an ID to ${what}. Get one at the DMV in game: it takes a minute.`);
}
