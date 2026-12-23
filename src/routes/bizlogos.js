// The logo maker and sign pictures (Galaxy Business > a company's Brand tab, or #/logos for a player without a company).
//
// A "design" is a finished PNG a member made in the logo maker (kind 'logo', with its recipe in `spec` so it can be edited
// again) or uploaded (kind 'image'). A company's logo is one of them: companies.logo = /api/biz/logos/<key>.
// In game, GalaxyLink (logosigns.py) puts any of them on a Logo Sign, Logo Banner or Hanging Logo Sign.
//
//   GET  /api/biz/designs                 my designs, my companies' designs, and my companies with their logos
//   POST /api/biz/designs                 { id?, kind, name, spec, companyId?, use?, image: { mime, data, width, height } }
//   POST /api/biz/designs/:id/use         { companyId } makes it the company's logo (Founder / Co-Founder)
//   POST /api/biz/designs/:id/delete
//   POST /api/biz/logo/:id/remove         a company goes back to its icon
//   GET  /api/biz/logos/:key              the picture (public: the key can't be guessed, and the game shows it in menus)
//   GET  /api/biz/designs/:key/game       the picture for the game server: { name, w, h, png (base64) }
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { randomToken } from "../lib/crypto.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, clean } from "./stocks.js";
import { readImage } from "./uploads.js";
import { fromGame } from "./bizgame.js";
import assets from "../generated/assets.js";

export const MAX_EDGE = 1024, MAX_BYTES = 900 * 1024, MAX_DESIGNS = 40, MAX_SPEC = 4000;
const KEY_RE = /^[a-z0-9]{24}$/;
const NETWORK_LOGO = /^\/img\/networks\/([a-z0-9-]{1,40})\.svg$/;   // logos that came with the website (Hillel's banks and card networks)
const logoPath = (key) => `/api/biz/logos/${key}`;
const newKey = () => randomToken(32).toLowerCase().replace(/[^a-z0-9]/g, "").padEnd(24, "0").slice(0, 24);

// The size a PNG really is, or null if it isn't the plain kind the game server reads (8-bit RGB or RGBA, not interlaced).
export function pngSize(b64) {
  let s;
  try { s = atob(b64.slice(0, 48)); } catch { return null; }
  if (s.length < 33 || !s.startsWith("\x89PNG\r\n\x1a\n") || s.slice(12, 16) !== "IHDR") return null;
  const u32 = (i) => ((s.charCodeAt(i) << 24) | (s.charCodeAt(i + 1) << 16) | (s.charCodeAt(i + 2) << 8) | s.charCodeAt(i + 3)) >>> 0;
  const w = u32(16), h = u32(20), depth = s.charCodeAt(24), colour = s.charCodeAt(25), interlace = s.charCodeAt(28);
  return depth === 8 && (colour === 2 || colour === 6) && interlace === 0 ? { w, h } : null;
}

async function myRoles(sql, xuid) {
  if (!xuid) return [];
  return sql`SELECT c.id, c.name, c.ticker, c.emoji, c.logo, min(r.k)::int AS k FROM (
      SELECT id AS cid, 0 AS k FROM companies WHERE owner_xuid = ${xuid}
      UNION ALL SELECT company_id, 1 FROM company_members WHERE xuid = ${xuid} AND role = 'cofounder'
      UNION ALL SELECT company_id, 2 FROM company_employees WHERE xuid = ${xuid}
    ) r JOIN companies c ON c.id = r.cid WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' GROUP BY c.id ORDER BY k, c.created_at`;
}
async function leadOf(sql, who, id) {
  const [c] = await sql`SELECT id, name, owner_xuid, logo FROM companies WHERE id = ${Math.floor(Number(id)) || 0} AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't there any more.");
  if (can(who.user, "manage_economy")) return c;
  if (who.xuid && c.owner_xuid === who.xuid) return c;
  const [m] = who.xuid ? await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${c.id} AND xuid = ${who.xuid} AND role = 'cofounder'` : [];
  if (!m) throw new HttpError(403, "Only the Founder and Co-Founders can change a company's logo.");
  return c;
}
async function mayUpload(sql, user) {
  const [u] = await sql`SELECT uploads_blocked FROM users WHERE id = ${user.id}`;
  if (u?.uploads_blocked) throw new HttpError(403, "Staff turned off picture uploads for your account.");
}

// GET /api/biz/designs
export async function list(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const cos = await myRoles(sql, who.xuid);
  const ids = cos.map((c) => Number(c.id));
  const rows = await sql`SELECT id, key, kind, name, spec, w, h, user_id, company_id, updated_at FROM biz_designs
                          WHERE user_id = ${who.user.id} OR company_id = ANY(${ids}::bigint[]) ORDER BY updated_at DESC LIMIT 200`;
  return json({
    ok: true, max: MAX_DESIGNS, used: rows.filter((r) => Number(r.user_id) === Number(who.user.id)).length,
    companies: cos.map((c) => {
      const net = NETWORK_LOGO.exec(c.logo || "");
      const own = /^\/api\/biz\/logos\/([a-z0-9]{24})$/.exec(c.logo || "");
      return { id: Number(c.id), name: c.name, ticker: c.ticker, emoji: c.emoji || "", logo: c.logo || "", lead: Number(c.k) < 2, logoKey: own ? own[1] : net ? `net-${net[1]}` : null };
    }),
    designs: rows.map((r) => ({ id: Number(r.id), key: r.key, kind: r.kind, name: r.name, spec: r.spec || null, w: r.w, h: r.h, url: logoPath(r.key),
      companyId: r.company_id ? Number(r.company_id) : null, mine: Number(r.user_id) === Number(who.user.id) })),
  });
}

// POST /api/biz/designs
export async function save(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  await mayUpload(sql, who.user);
  await rateLimit(env, "POLL_LIMITER", `bizdesign:${who.user.id}`);
  const body = await readJson(request, 1_400_000);
  const kind = body.kind === "image" ? "image" : "logo";
  const img = readImage(body.image, MAX_BYTES);
  const size = img.mime === "image/png" ? pngSize(img.b64) : null;
  if (!size) throw new HttpError(400, "That picture couldn't be read. Try again.");
  if (size.w < 16 || size.h < 16 || size.w > MAX_EDGE || size.h > MAX_EDGE) throw new HttpError(400, `Pictures can be up to ${MAX_EDGE} pixels wide and high.`);
  const name = (String(body.name || "").trim() ? await clean(sql, body.name, 40, "Name") : "") || (kind === "logo" ? "Logo" : "Picture");
  let spec = null;
  if (kind === "logo" && body.spec && typeof body.spec === "object") {
    spec = JSON.stringify(body.spec);
    if (spec.length > MAX_SPEC) throw new HttpError(400, "That design is too large to save.");
    for (const text of [body.spec.name, body.spec.tag, body.spec.ini]) if (text) await clean(sql, String(text), 60, "Logo text");   // the same word filter as company names
  }
  const company = body.companyId ? await leadOf(sql, who, body.companyId) : null;
  const key = newKey();   // a new picture always gets a new address, so nobody keeps seeing the old one
  let row = null;
  const id = Math.floor(Number(body.id)) || 0;
  if (id) {
    const [old] = await sql`SELECT id, key, user_id, company_id FROM biz_designs WHERE id = ${id}`;
    if (!old) throw new HttpError(404, "That design was removed. Save it as a new one.");
    if (Number(old.user_id) !== Number(who.user.id)) {
      if (!old.company_id) throw new HttpError(403, "That design isn't yours.");
      await leadOf(sql, who, old.company_id);
    }
    [row] = await sql`UPDATE biz_designs SET key = ${key}, name = ${name}, spec = ${spec}::jsonb, w = ${size.w}, h = ${size.h}, data = decode(${img.b64}, 'base64'),
                        company_id = COALESCE(${company ? Number(company.id) : null}::bigint, company_id), updated_at = now() WHERE id = ${id} RETURNING id`;
    await sql`UPDATE companies SET logo = ${logoPath(key)} WHERE logo = ${logoPath(old.key)}`;   // companies already using it get the new version
  } else {
    [row] = await sql`INSERT INTO biz_designs (key, user_id, company_id, kind, name, spec, w, h, data)
                      SELECT ${key}, ${who.user.id}, ${company ? Number(company.id) : null}::bigint, ${kind}, ${name}, ${spec}::jsonb, ${size.w}, ${size.h}, decode(${img.b64}, 'base64')
                       WHERE (SELECT count(*) FROM biz_designs WHERE user_id = ${who.user.id}) < ${MAX_DESIGNS} RETURNING id`;
    if (!row) throw new HttpError(400, `You can keep ${MAX_DESIGNS} designs. Delete an old one first.`);
  }
  if (company && body.use) await sql`UPDATE companies SET logo = ${logoPath(key)} WHERE id = ${company.id}`;
  return json({ ok: true, id: Number(row.id), key, url: logoPath(key), message: company && body.use ? `Saved. It's now ${company.name}'s logo.` : "Saved to your designs." });
}

async function readable(sql, who, id) {
  const [d] = await sql`SELECT id, key, user_id, company_id FROM biz_designs WHERE id = ${Math.floor(Number(id)) || 0}`;
  if (!d) throw new HttpError(404, "That design was removed.");
  return { d, mine: Number(d.user_id) === Number(who.user.id) };
}

// POST /api/biz/designs/:id/use { companyId }
export async function use(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const { d, mine } = await readable(sql, who, params.id);
  const c = await leadOf(sql, who, (await readJson(request)).companyId);
  if (!mine && Number(d.company_id) !== Number(c.id)) throw new HttpError(403, "That design isn't yours.");
  await sql`UPDATE companies SET logo = ${logoPath(d.key)} WHERE id = ${c.id}`;
  await sql`UPDATE biz_designs SET company_id = ${c.id} WHERE id = ${d.id} AND company_id IS NULL`;
  return json({ ok: true, message: `It's now ${c.name}'s logo.` });
}

// POST /api/biz/designs/:id/delete (its maker, the company's Founders, or staff who can remove pictures)
export async function remove(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const { d, mine } = await readable(sql, who, params.id);
  if (!mine && !can(who.user, "remove_pictures")) {
    if (!d.company_id) throw new HttpError(403, "That design isn't yours.");
    await leadOf(sql, who, d.company_id);
  }
  await sql`UPDATE companies SET logo = '' WHERE logo = ${logoPath(d.key)}`;
  await sql`DELETE FROM biz_designs WHERE id = ${d.id}`;
  return json({ ok: true, message: "Deleted. Signs already up in game keep their picture." });
}

// POST /api/biz/logo/:id/remove
export async function clearLogo(request, env, ctx, url, params) {
  const sql = getDb(env);
  const c = await leadOf(sql, await me(request, env, sql), params.id);
  await sql`UPDATE companies SET logo = '' WHERE id = ${c.id}`;
  return json({ ok: true, message: "Logo removed. Your company shows its icon again." });
}

// GET /api/biz/logos/:key
export async function picture(request, env, ctx, url, params) {
  const [row] = KEY_RE.test(params.key) ? await getDb(env)`SELECT encode(data, 'base64') AS b64 FROM biz_designs WHERE key = ${params.key}` : [];
  if (!row) return new Response("Not found", { status: 404 });
  const bytes = Uint8Array.from(atob(row.b64.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox", "Cross-Origin-Resource-Policy": "cross-origin" } });
}

// GET /api/biz/designs/:key/game   (only from the game server: a design of theirs, their company's, or a logo that came with the website)
export async function forGame(request, env, ctx, url, params) {
  if (!fromGame(request)) throw new HttpError(403, "This is for signs in game.");
  const user = await requireUser(request, env);
  const net = /^net-([a-z0-9-]{1,40})$/.exec(params.key);
  if (net) {
    const png = assets[`/img/networks/${net[1]}.png`]?.base64;
    const size = png && pngSize(png);
    if (!size) throw new HttpError(404, "That logo isn't there any more.");
    return json({ ok: true, name: net[1], ...size, png });
  }
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const ids = (await myRoles(sql, who.xuid)).map((c) => Number(c.id));
  const [d] = await sql`SELECT name, w, h, encode(data, 'base64') AS b64 FROM biz_designs WHERE key = ${params.key} AND (user_id = ${user.id} OR company_id = ANY(${ids}::bigint[]))`;
  if (!d) throw new HttpError(404, "That design was changed or removed. Pick it again from the list.");
  return json({ ok: true, name: d.name, w: d.w, h: d.h, png: d.b64.replace(/\s+/g, "") });
}

export const routes = [
  ["GET", "/api/biz/designs", list],
  ["POST", "/api/biz/designs", save],
  ["POST", "/api/biz/designs/:id/use", use],
  ["POST", "/api/biz/designs/:id/delete", remove],
  ["GET", "/api/biz/designs/:key/game", forGame],
  ["POST", "/api/biz/logo/:id/remove", clearLogo],
  ["GET", "/api/biz/logos/:key", picture],
];
