// Pictures for Galaxy Business (portfolios, showcase posts, project references). The browser shrinks them first
// (see public/biz/images.js); the server checks the type and size, and keeps them in the database.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { readImage } from "./uploads.js";

const MAX_BYTES = 400 * 1024;
const MAX_PER_MEMBER = 200;

// POST /api/biz/images { mime, data (base64), width, height } -> { id, url, w, h }
export async function upload(request, env) {
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await rateLimit(env, "POLL_LIMITER", `bizimg:${user.id}`);
  const img = readImage(await readJson(request, 700_000), MAX_BYTES);
  const sql = getDb(env);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM biz_images WHERE user_id = ${user.id}`;
  if (n >= MAX_PER_MEMBER) throw new HttpError(429, "You've reached the picture limit. Remove some of your older posts first.");
  const [row] = await sql`INSERT INTO biz_images (user_id, mime, w, h, data) VALUES (${user.id}, ${img.mime}, ${img.w}, ${img.h}, decode(${img.b64}, 'base64')) RETURNING id`;
  return json({ ok: true, id: Number(row.id), url: `/api/biz/images/${Number(row.id)}`, w: img.w, h: img.h });
}

// GET /api/biz/images/:id (signed-in members)
export async function view(request, env, ctx, url, params) {
  await requireUser(request, env);
  const [row] = await getDb(env)`SELECT mime, encode(data, 'base64') AS b64 FROM biz_images WHERE id = ${Number(params.id) || 0}`;
  if (!row) return new Response("Not found", { status: 404 });
  const bytes = Uint8Array.from(atob(row.b64.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { "Content-Type": row.mime, "Cache-Control": "private, max-age=604800, immutable", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox", "Cross-Origin-Resource-Policy": "same-origin" } });
}

// POST /api/biz/images/:id/delete (the owner, or staff who can remove pictures)
export async function remove(request, env, ctx, url, params) {
  const user = await requireUser(request, env);
  const sql = getDb(env);
  const done = await sql`DELETE FROM biz_images WHERE id = ${Number(params.id) || 0} AND (user_id = ${user.id} OR ${can(user, "remove_pictures")}) RETURNING id`;
  if (!done.length) throw new HttpError(404, "That picture isn't yours.");
  return json({ ok: true });
}

export const routes = [
  ["POST", "/api/biz/images", upload],
  ["GET", "/api/biz/images/:id", view],
  ["POST", "/api/biz/images/:id/delete", remove],
];
