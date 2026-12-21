// Places on the server map (galaxymc.us/map), on top of what the game sends live (spawn, warps, plots, shops):
// - Towns: drawn by themselves where the town's shared plots are (town_plots), with the town's colour.
// - Businesses: a Galaxy Business founder or co-founder pins where their company is.
// - Landmarks: staff with "Server map" (or the Mod Panel) pin official places (spawn buildings, the bank, the DMV...).
// - Player places: any member with a linked Minecraft account pins a place worth visiting (a build, a farm, a view).
// Names and descriptions go through the chat filter. Staff can remove any place; makers can edit or remove theirs.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { checkMessage, compileWordList } from "../lib/filter.js";

const KINDS = ["landmark", "business", "place"];
const MAX_PLACES = 5;           // player places per member
const MAX_BUSINESS = 3;         // pins per company
const isStaff = (user) => can(user, "server_map") || can(user, "mod_panel") || can(user, "admin_panel");

async function myPlayer(sql, user) {
  const [p] = await sql`SELECT p.xuid, p.gamertag FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  return p || null;
}

// Companies this member runs (founder or co-founder), for "Business" pins.
async function myCompanies(sql, user, xuid) {
  return sql`SELECT c.id, c.name, c.emoji FROM companies c
              WHERE c.status = 'active' AND (c.owner_user_id = ${user.id} OR (${xuid}::text IS NOT NULL AND (c.owner_xuid = ${xuid}
                    OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid}))))
              ORDER BY c.name`;
}

async function filtered(sql, text, max, what) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const check = checkMessage(t, compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`), { allowLinks: false, maxLength: max });
  if (!check.ok) throw new HttpError(400, `${what}: ${check.message || "that isn't allowed."}`);
  return check.text;
}

const coord = (v) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || Math.abs(n) > 3e7) throw new HttpError(400, "Pick a spot on the map.");
  return n;
};

// For GET /api/map/info: towns, businesses, landmarks and player places (with what the viewer may change).
export async function mapPlaces(sql, user) {
  const staff = isStaff(user);
  const [places, towns] = await Promise.all([
    sql`SELECT mp.id, mp.kind, mp.name, mp.about, mp.x, mp.z, mp.user_id, mp.maker_name, mp.company_id, mp.created_at,
               c.name AS company, c.emoji AS company_emoji, c.ticker
          FROM map_places mp LEFT JOIN companies c ON c.id = mp.company_id
         WHERE mp.removed_at IS NULL AND (mp.company_id IS NULL OR c.status = 'active')
         ORDER BY mp.kind, mp.name LIMIT 600`.catch(() => []),
    sql`SELECT t.id, t.name, t.motto, t.color, round(avg(tp.x))::int AS x, round(avg(tp.z))::int AS z, count(tp.*)::int AS plots,
               (SELECT count(*)::int FROM town_members m WHERE m.town_id = t.id) AS members,
               (SELECT p.gamertag FROM players p WHERE p.xuid = t.mayor_xuid) AS mayor
          FROM towns t JOIN town_plots tp ON tp.town_id = t.id GROUP BY t.id`.catch(() => []),
  ]);
  return {
    places: places.map((p) => ({
      id: Number(p.id), kind: p.kind, name: p.name, about: p.about, x: p.x, z: p.z, by: p.maker_name,
      company: p.company_id ? { id: Number(p.company_id), name: p.company, emoji: p.company_emoji || "", ticker: p.ticker } : null,
      mine: Number(p.user_id) === Number(user.id), canEdit: staff || Number(p.user_id) === Number(user.id),
    })),
    towns: towns.map((t) => ({ id: Number(t.id), name: t.name, motto: t.motto, color: t.color, x: t.x, z: t.z, plots: t.plots, members: t.members, mayor: t.mayor || "" })),
    placeRights: { staff },
  };
}

// GET /api/map/places/options: what this member can pin (for the "Add a place" dialog).
export async function placeOptions(request, env) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const p = await myPlayer(sql, user);
  const [n] = await sql`SELECT count(*)::int AS n FROM map_places WHERE user_id = ${user.id} AND kind = 'place' AND removed_at IS NULL`;
  return json({ ok: true, linked: Boolean(p), staff: isStaff(user), companies: (await myCompanies(sql, user, p?.xuid || null)).map((c) => ({ id: Number(c.id), name: c.name, emoji: c.emoji || "" })),
    placesLeft: Math.max(0, MAX_PLACES - n.n), maxPlaces: MAX_PLACES });
}

// POST /api/map/places { kind, name, about, x, z, companyId }
export async function createPlace(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "AUTH_LIMITER", `mapplace:${user.id}`);
  const sql = getDb(env);
  const b = await readJson(request);
  const kind = KINDS.includes(b.kind) ? b.kind : "place";
  const staff = isStaff(user);
  const p = await myPlayer(sql, user);
  if (!p && !staff) throw new HttpError(409, "Link your Minecraft account first (Account settings > Link), so people know who made the place.");
  let companyId = null;
  if (kind === "landmark" && !staff) throw new HttpError(403, "Only staff can add landmarks. Add it as a place instead.");
  if (kind === "business") {
    const mine = await myCompanies(sql, user, p?.xuid || null);
    const c = mine.find((x) => Number(x.id) === Number(b.companyId)) || (staff ? (await sql`SELECT id, name FROM companies WHERE id = ${Number(b.companyId) || 0} AND status = 'active'`)[0] : null);
    if (!c) throw new HttpError(403, "Pick a business you founded or co-founded.");
    companyId = Number(c.id);
    const [n] = await sql`SELECT count(*)::int AS n FROM map_places WHERE company_id = ${companyId} AND removed_at IS NULL`;
    if (n.n >= MAX_BUSINESS) throw new HttpError(409, `A business can have up to ${MAX_BUSINESS} places on the map. Remove one first.`);
  }
  if (kind === "place" && !staff) {
    const [n] = await sql`SELECT count(*)::int AS n FROM map_places WHERE user_id = ${user.id} AND kind = 'place' AND removed_at IS NULL`;
    if (n.n >= MAX_PLACES) throw new HttpError(409, `You can have up to ${MAX_PLACES} places on the map. Remove one first.`);
  }
  const name = await filtered(sql, b.name, 40, "Name");
  if (name.length < 2) throw new HttpError(400, "Give the place a name.");
  const about = await filtered(sql, b.about, 200, "Description");
  const x = coord(b.x), z = coord(b.z);
  const [row] = await sql`INSERT INTO map_places (kind, name, about, x, z, user_id, maker_name, company_id)
                          VALUES (${kind}, ${name}, ${about}, ${x}, ${z}, ${user.id}, ${p?.gamertag || user.username}, ${companyId}) RETURNING id`;
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'map.place.add', ${JSON.stringify({ id: Number(row.id), kind, name, x, z })}::jsonb)`.catch(() => {});
  return json({ ok: true, id: Number(row.id), message: `${name} is on the map.` });
}

// POST /api/map/places/:id { action: "edit", name, about, x, z } | { action: "remove" }
export async function placeAction(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const id = Number(params.id);
  const [pl] = await sql`SELECT * FROM map_places WHERE id = ${Number.isInteger(id) ? id : 0} AND removed_at IS NULL`;
  if (!pl) throw new HttpError(404, "That place isn't on the map any more.");
  const staff = isStaff(user);
  if (!staff && Number(pl.user_id) !== Number(user.id)) throw new HttpError(403, "Only the person who added this place (or staff) can change it.");
  const b = await readJson(request);
  if (b.action === "remove") {
    await sql`UPDATE map_places SET removed_at = now(), removed_by = ${user.id} WHERE id = ${pl.id}`;
    await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, 'map.place.remove', ${JSON.stringify({ id: Number(pl.id), name: pl.name, by: pl.maker_name })}::jsonb)`.catch(() => {});
    return json({ ok: true, message: `${pl.name} was taken off the map.` });
  }
  if (b.action !== "edit") throw new HttpError(400, "Unknown action.");
  await rateLimit(env, "AUTH_LIMITER", `mapplace:${user.id}`);
  const name = await filtered(sql, b.name, 40, "Name");
  if (name.length < 2) throw new HttpError(400, "Give the place a name.");
  const about = await filtered(sql, b.about, 200, "Description");
  const x = b.x == null ? pl.x : coord(b.x), z = b.z == null ? pl.z : coord(b.z);
  await sql`UPDATE map_places SET name = ${name}, about = ${about}, x = ${x}, z = ${z}, updated_at = now() WHERE id = ${pl.id}`;
  return json({ ok: true, message: "Saved." });
}
