// Galaxy ID: sign in once on galaxymc.us and carry that sign-in over to the Galaxy Business app (biz.galaxymc.us),
// which is a different address and so can't share the cookie. The business app never sees a password:
// galaxymc.us hands it a one-time code that works for 2 minutes, and the app swaps it for its own sign-in.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { randomToken, sha256 } from "../lib/crypto.js";
import { requireUser, createSession, sessionCookie, isActingRequest } from "../lib/auth.js";
import { limit, clientIp } from "../lib/ratelimit.js";

// POST /api/id/grant (signed in on galaxymc.us) -> { code }
export async function grant(request, env) {
  const user = await requireUser(request, env);
  if (await isActingRequest(request, env)) throw new HttpError(403, "Go back to your own account first.");
  await limit(env, "AUTH_LIMITER", "idgrant:" + clientIp(request));
  const sql = getDb(env);
  const code = randomToken(32);
  await sql`DELETE FROM id_codes WHERE expires_at < now()`;
  await sql`INSERT INTO id_codes (code_hash, user_id, expires_at) VALUES (${await sha256(code)}, ${user.id}, now() + interval '2 minutes')`;
  return json({ ok: true, code });
}

// POST /api/id/exchange { code } -> signs this address in as that member (one use)
export async function exchange(request, env) {
  await limit(env, "AUTH_LIMITER", "idx:" + clientIp(request));
  const body = await readJson(request);
  const code = String(body.code || "");
  if (!code || code.length > 100) throw new HttpError(400, "That sign-in link isn't valid. Start again.");
  const sql = getDb(env);
  const [row] = await sql`DELETE FROM id_codes WHERE code_hash = ${await sha256(code)} AND expires_at > now() RETURNING user_id`;
  if (!row) throw new HttpError(401, "That sign-in link has expired. Start again.");
  const [u] = await sql`SELECT id, banned FROM users WHERE id = ${row.user_id}`;
  if (!u || u.banned) throw new HttpError(403, "This account can't sign in.");
  const token = await createSession(sql, u.id);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token) });
}
