// IDs and records (Government app > My wallet, and Records for the DMV and the police).
//   * An ID is an in-game card: gamertag, number, date. Nothing about the real person is ever asked or kept.
//     Players get one at the DMV desk in game (plugin govrecords.py -> POST /api/plugin/gov/id). Everyone who already had a
//     driver's license or a company got one for free.
//   * Driver's licenses, cars and fines live in the game. The plugin sends each player's when it changes (gov_records),
//     and carries out what DMV staff decide here (gov_license_actions).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { isOwner } from "../lib/names.js";
import { idDeskOpen } from "../lib/entity.js";
import { me, linked, clean } from "./stocks.js";
import { tell } from "./bank.js";
import { government } from "./banks.js";
import { govAccess } from "./budget.js";
import { headUrlFor } from "./heads.js";
import { ID_FEE } from "../../public/js/entity-math.js";

const WALLET = "/gov#/home";
const XUID_RE = /^\d{1,20}$/;
const siteOwner = (env, user) => Boolean(user) && isOwner(env, user.username, user.platform === "bedrock");
const shapeId = (i) => (i ? { number: i.number, name: i.name, status: i.status, note: i.note, issued: i.issued_at } : null);

// ---------- IDs ----------
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newNumber = () => `ID-${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => LETTERS[b % LETTERS.length]).join("")}`;
// Gives a player their ID (the one they have, when they already do).
export async function issueId(sql, xuid, name, by) {
  for (let i = 0; i < 6; i++) {
    const [made] = await sql`INSERT INTO gov_ids (xuid, name, number, issued_by) VALUES (${xuid}::text, ${name}::text, ${newNumber()}::text, ${by}::text) ON CONFLICT DO NOTHING RETURNING *`;
    if (made) return { ...made, fresh: true };
    const [have] = await sql`SELECT * FROM gov_ids WHERE xuid = ${xuid}`;
    if (have) return have;
  }
  throw new HttpError(503, "Couldn't make an ID number. Try again.");
}

// ---------- who may look people up ----------
// { dmv, police }: the parts of a record this person sees. The President, the server owner and officials who run agencies see both.
async function clerk(env, sql, who) {
  const gov = await government(sql);
  const a = await govAccess(env, sql, who, gov);
  const boss = siteOwner(env, who.user) || a.leader;
  if (boss || a.powers.has("agencies")) return { dmv: true, police: true, boss };
  if (!who.xuid || !gov) return { dmv: false, police: false, boss: false };
  const rows = await sql`SELECT a.kind FROM gov_agencies a JOIN companies c ON c.id = a.company_id WHERE a.gov_id = ${gov.id} AND c.status = 'active' AND a.kind IN ('dmv', 'police', 'courts')
                            AND (a.head_xuid = ${who.xuid} OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${who.xuid}))`;
  const kinds = new Set(rows.map((r) => r.kind));
  return { dmv: kinds.has("dmv"), police: kinds.has("police") || kinds.has("courts"), boss: false };
}
async function start(request, env, write = "") {
  const sql = getDb(env);
  const who = write ? linked(await me(request, env, sql)) : await me(request, env, sql);
  if (write) await rateLimit(env, "POLL_LIMITER", `rec${write}:${who.user.id}`);
  return { sql, who };
}

// GET /api/government/me: my ID, license, cars and fines
export async function mine(request, env) {
  const { sql, who } = await start(request, env);
  const x = who.xuid || "";
  const [[p], [id], [r], desk, see] = await Promise.all([
    x ? sql`SELECT xuid, head_at, gamerpic_at FROM players WHERE xuid = ${x}` : [],
    x ? sql`SELECT * FROM gov_ids WHERE xuid = ${x}` : [], x ? sql`SELECT data, updated_at FROM gov_records WHERE xuid = ${x}` : [], idDeskOpen(sql), clerk(env, sql, who),
  ]);
  return json({ ok: true, linked: Boolean(x), name: who.name, head: headUrlFor(p), id: shapeId(id), idNeeded: desk, idFee: ID_FEE, record: r?.data || null, updatedAt: r?.updated_at || null, canLookUp: see.dmv || see.police });
}

// GET /api/government/records?name=: look a player up (DMV, police and court teams, and the government)
export async function lookUp(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const see = await clerk(env, sql, who);
  if (!see.dmv && !see.police) throw new HttpError(403, "Only the DMV, the police, the courts and the government can look people up.");
  await rateLimit(env, "POLL_LIMITER", `reclook:${who.user.id}`);
  const name = String(url.searchParams.get("name") || "").trim().replace(/^@/, "").slice(0, 32);
  if (!name) throw new HttpError(400, "Type a gamertag, an ID number or a plate.");
  const [p] = await sql`
    SELECT p.xuid, p.gamertag FROM players p WHERE lower(p.gamertag) = lower(${name})
    UNION ALL SELECT i.xuid, i.name FROM gov_ids i WHERE i.number = upper(${name})
    UNION ALL SELECT r.xuid, p.gamertag FROM gov_records r JOIN players p ON p.xuid = r.xuid WHERE r.data->'license'->>'number' = upper(${name}) OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(r.data->'cars', '[]'::jsonb)) c WHERE upper(c->>'plate') = upper(${name}))
    LIMIT 1`;
  if (!p) throw new HttpError(404, "Nobody has that gamertag, ID number, license number or plate.");
  const [[h], [id], [r], waiting] = await Promise.all([
    sql`SELECT xuid, head_at, gamerpic_at FROM players WHERE xuid = ${p.xuid}`,
    sql`SELECT * FROM gov_ids WHERE xuid = ${p.xuid}`, sql`SELECT data, updated_at FROM gov_records WHERE xuid = ${p.xuid}`,
    sql`SELECT action, by_name, created_at FROM gov_license_actions WHERE xuid = ${p.xuid} AND done_at IS NULL ORDER BY id`,
  ]);
  const d = r?.data || {};
  const record = { license: d.license || null, cars: d.cars || [], school: see.dmv ? d.school || [] : undefined, fines: see.police ? d.fines || [] : undefined, police: see.police ? d.police || null : undefined };
  return json({ ok: true, person: { xuid: p.xuid, name: p.gamertag, head: headUrlFor(h), id: shapeId(id), record, updatedAt: r?.updated_at || null, waiting: waiting.map((w) => w.action) }, can: { dmv: see.dmv, police: see.police, self: p.xuid === who.xuid && !see.boss } });
}

async function dmvAct(request, env) {
  const { sql, who } = await start(request, env, "dmv");
  const see = await clerk(env, sql, who), body = await readJson(request);
  if (!see.dmv) throw new HttpError(403, "Only the DMV and the government can do that.");
  const [p] = await sql`SELECT xuid, gamertag FROM players WHERE xuid = ${String(body.xuid || "")}`;
  if (!p) throw new HttpError(404, "That player isn't here.");
  if (p.xuid === who.xuid && !see.boss) throw new HttpError(403, "Someone else has to do that for you.");
  const reason = String(body.reason || "").trim() ? await clean(sql, body.reason, 160, "The reason") : "";
  return { sql, who, body, p, reason };
}
// POST /api/government/records/license { xuid, action: "suspend" | "restore" | "revoke", reason }: the game carries it out
export async function licenseAct(request, env) {
  const { sql, who, body, p, reason } = await dmvAct(request, env);
  const action = String(body.action || "");
  if (!["suspend", "restore", "revoke"].includes(action)) throw new HttpError(400, "Unknown action.");
  const [r] = await sql`SELECT data FROM gov_records WHERE xuid = ${p.xuid}`;
  const lic = r?.data?.license;
  if (!lic) throw new HttpError(404, `${p.gamertag} has no driver's license.`);
  if (action === "suspend" && lic.status === "suspended") throw new HttpError(409, "It's already suspended.");
  if (action === "restore" && lic.status === "valid") throw new HttpError(409, "It's already valid.");
  if (action !== "restore" && reason.length < 3) throw new HttpError(400, "Tell them why.");
  await sql`INSERT INTO gov_license_actions (xuid, action, reason, by_name) VALUES (${p.xuid}::text, ${action}::text, ${reason}::text, ${who.name}::text)`;
  const next = action === "revoke" ? null : { ...lic, status: action === "suspend" ? "suspended" : "valid" };
  await sql`UPDATE gov_records SET data = jsonb_set(data, '{license}', ${JSON.stringify(next)}::jsonb) WHERE xuid = ${p.xuid}`;
  const said = { suspend: "suspended", restore: "restored", revoke: "taken away" }[action];
  await tell(env, sql, p.xuid, `Your driver's license was ${said}`, reason || (action === "restore" ? "You can drive again." : "Talk to the DMV."), "gov-license", WALLET);
  return json({ ok: true, message: `${p.gamertag}'s license is ${said}. The game follows within a minute.` });
}
// POST /api/government/records/id { xuid, action: "issue" | "cancel" | "restore", reason }
export async function idAct(request, env) {
  const { sql, who, body, p, reason } = await dmvAct(request, env);
  if (body.action === "issue") {
    const i = await issueId(sql, p.xuid, p.gamertag, who.name);
    if (!i.fresh) throw new HttpError(409, `${p.gamertag} already has an ID (${i.number}).`);
    await tell(env, sql, p.xuid, "You have an ID", `Your number is ${i.number}. See it in the Government app.`, "gov-id", WALLET);
    return json({ ok: true, message: `${p.gamertag} has an ID now: ${i.number}.` });
  }
  if (!["cancel", "restore"].includes(body.action)) throw new HttpError(400, "Unknown action.");
  const off = body.action === "cancel";
  if (off && reason.length < 3) throw new HttpError(400, "Tell them why.");
  const [i] = await sql`UPDATE gov_ids SET status = ${off ? "cancelled" : "valid"}::text, note = ${off ? reason : ""}::text, changed_at = now() WHERE xuid = ${p.xuid} AND status = ${off ? "valid" : "cancelled"}::text RETURNING number`;
  if (!i) throw new HttpError(409, off ? "They have no valid ID." : "Their ID isn't cancelled.");
  await tell(env, sql, p.xuid, off ? "Your ID was cancelled" : "Your ID is valid again", off ? reason : `No. ${i.number}`, "gov-id", WALLET);
  return json({ ok: true, message: `ID ${i.number} is ${off ? "cancelled" : "valid again"}.` });
}

// ---------- the game server ----------
async function pluginOnly(request, env) {
  const { checkSecret } = await import("./plugin.js");
  await checkSecret(request, env);
  return getDb(env);
}
const str = (v, n) => String(v ?? "").slice(0, n);
const int = (v) => Math.max(0, Math.floor(Number(v) || 0));
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
// Only the fields the app shows are kept.
export function cleanRecord(d) {
  const L = d?.license, P = d?.police;
  return {
    license: L ? { number: str(L.number, 20), status: L.status === "suspended" ? "suspended" : "valid", issued: int(L.issued) } : null,
    cars: list(d?.cars, 30).map((c) => ({ id: str(c?.id, 20), name: str(c?.name, 40), color: str(c?.color, 20), plate: str(c?.plate, 12), bought: int(c?.bought), broken: Boolean(c?.broken), atDmv: Boolean(c?.atDmv),
      insurance: c?.insurance ? { plan: str(c.insurance.plan, 40), until: int(c.insurance.until) } : null })),
    school: list(d?.school, 20).map((s) => str(s, 40)),
    fines: list(d?.fines, 10).map((f) => ({ id: str(f?.id, 20), cents: int(f?.cents), reason: str(f?.reason, 160), due: int(f?.due), status: str(f?.status, 20) })),
    police: { owed: int(P?.owed), fines: int(P?.fines), arrests: int(P?.arrests), wanted: Boolean(P?.wanted) },
  };
}
// POST /api/plugin/gov/records { players: [{ xuid, data }], done: [action ids], idDesk, idsMark }
//   -> { actions: [{ id, xuid, action, by }], idsMark, ids: { xuid: number } (only when the mark changed) }
export async function pluginRecords(request, env) {
  const sql = await pluginOnly(request, env);
  const body = await readJson(request, 2_000_000);
  const done = list(body.done, 200).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
  if (done.length) await sql`UPDATE gov_license_actions SET done_at = now() WHERE id = ANY(${done}::bigint[]) AND done_at IS NULL`;
  const people = list(body.players, 200).filter((p) => XUID_RE.test(String(p?.xuid || ""))).map((p) => ({ xuid: String(p.xuid), data: cleanRecord(p.data) }));
  if (people.length) {
    // someone whose license change is still on its way keeps what the DMV decided here
    await sql`INSERT INTO gov_records (xuid, data, updated_at) SELECT x.xuid, x.data, now() FROM jsonb_to_recordset(${JSON.stringify(people)}::jsonb) AS x(xuid text, data jsonb)
              ON CONFLICT (xuid) DO UPDATE SET updated_at = now(), data = CASE WHEN EXISTS (SELECT 1 FROM gov_license_actions a WHERE a.xuid = excluded.xuid AND a.done_at IS NULL)
                THEN jsonb_set(excluded.data, '{license}', COALESCE(gov_records.data->'license', 'null'::jsonb)) ELSE excluded.data END`;
    // drivers from before IDs existed get one for free (since then the DMV asks for an ID first)
    const drivers = people.filter((p) => p.data.license).map((p) => p.xuid);
    if (drivers.length) {
      const none = await sql`SELECT p.xuid, p.gamertag FROM players p WHERE p.xuid = ANY(${drivers}::text[]) AND NOT EXISTS (SELECT 1 FROM gov_ids i WHERE i.xuid = p.xuid)`;
      for (const p of none) await issueId(sql, p.xuid, p.gamertag, "Driver's license");
    }
  }
  if (typeof body.idDesk === "boolean" && body.idDesk !== (await idDeskOpen(sql))) {
    await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('gov_id_desk', ${JSON.stringify({ on: body.idDesk })}::jsonb, 'GalaxyLink') ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  }
  const [[m], actions] = await Promise.all([
    sql`SELECT count(*) || ':' || COALESCE((extract(epoch FROM max(changed_at)) * 1000)::bigint, 0) AS mark FROM gov_ids`,
    sql`SELECT id, xuid, action, by_name FROM gov_license_actions WHERE done_at IS NULL ORDER BY id LIMIT 50`,
  ]);
  const out = { ok: true, actions: actions.map((a) => ({ id: Number(a.id), xuid: a.xuid, action: a.action, by: a.by_name })), idsMark: m.mark };
  if (body.idsMark !== m.mark) out.ids = Object.fromEntries((await sql`SELECT xuid, number FROM gov_ids WHERE status = 'valid'`).map((i) => [i.xuid, i.number]));
  return json(out);
}
// POST /api/plugin/gov/id { xuid, name }: the DMV desk made someone an ID (the game took the fee)
export async function pluginId(request, env) {
  const sql = await pluginOnly(request, env);
  const body = await readJson(request), xuid = String(body.xuid || "");
  if (!XUID_RE.test(xuid)) throw new HttpError(400, "Bad player data.");
  const [p] = await sql`SELECT gamertag FROM players WHERE xuid = ${xuid}`;
  const i = await issueId(sql, xuid, p?.gamertag || str(body.name, 32) || "Player", "The DMV");
  if (i.status !== "valid") return json({ ok: false, error: "Your ID was cancelled. Talk to the DMV's team or staff." });
  return json({ ok: true, number: i.number, fresh: Boolean(i.fresh) });
}

export const routes = [
  ["GET", "/api/government/me", mine],
  ["GET", "/api/government/records", lookUp],
  ["POST", "/api/government/records/license", licenseAct],
  ["POST", "/api/government/records/id", idAct],
  ["POST", "/api/plugin/gov/records", pluginRecords],
  ["POST", "/api/plugin/gov/id", pluginId],
];
