// Control Panel > Moderation > Plot photos: look at the newest plot photos, remove the ones that break the rules,
// stop a player adding photos for a while, and (admins) pause plot photos for everyone.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { can } from "../lib/perms.js";
import { voiceStub } from "./voice.js";
import { notify } from "./notify.js";
import { Buffer } from "node:buffer";

const PAGE = 36;
const FOREVER_HOURS = 24 * 365 * 100;      // "until staff allow it again"

// Is this player stopped from adding plot photos right now? ({ until, reason } or null)
export async function activeBlock(sql, xuid) {
  if (!xuid) return null;
  const [b] = await sql`SELECT until, reason FROM plot_photo_blocks WHERE xuid = ${xuid} AND until > now()`;
  return b || null;
}
export async function photosPaused(sql) {
  const [r] = await sql`SELECT 1 AS x FROM economy_config WHERE key = 'plotphotos_off'`;
  return Boolean(r);
}

async function requireMod(request, env) {
  const user = await requireUser(request, env);
  if (!can(user, "remove_pictures")) throw new HttpError(403, "Your rank can't moderate pictures.");
  return user;
}

const audit = (sql, actor, action, details) => sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${actor.id}, ${`plotphotos.${action}`}, ${JSON.stringify(details)}::jsonb)`.catch(() => {});

async function ownerUserId(sql, xuid) {
  const [u] = await sql`SELECT u.id FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE p.xuid = ${xuid}`;
  return u?.id || null;
}
async function tell(env, sql, xuid, title, body) {
  const id = await ownerUserId(sql, xuid);
  if (id) await notify(env, [Number(id)], "community", { title, body, url: "/map", tag: `plotphotos-${xuid}` }).catch(() => {});
}
const words = (hours) => (hours >= FOREVER_HOURS ? "until staff allow it again" : hours < 48 ? `for ${hours} hour${hours === 1 ? "" : "s"}` : `for ${Math.round(hours / 24)} days`);

// GET /api/panel/plot-photos?before=ID
export async function list(request, env, ctx, url) {
  const user = await requireMod(request, env);
  const sql = getDb(env);
  const before = Number(url.searchParams.get("before")) || 0;
  const rows = await sql`
    SELECT x.id, x.plot_id, x.width, x.height, x.created_at, s.owner_xuid, s.caption, p.gamertag AS owner, b.until AS blocked_until, b.reason AS blocked_reason
      FROM plot_photos x
      LEFT JOIN plot_showcase s ON s.plot_id = x.plot_id
      LEFT JOIN players p ON p.xuid = s.owner_xuid
      LEFT JOIN plot_photo_blocks b ON b.xuid = s.owner_xuid AND b.until > now()
     WHERE (${before} = 0 OR x.id < ${before})
     ORDER BY x.id DESC LIMIT ${PAGE + 1}`;
  const live = await voiceStub(env).fetch("https://voice/internal/map").then((r) => r.json()).catch(() => ({}));
  const labels = new Map((live.plots || []).map((p) => [String(p.id), p.label || (p.owner ? `${p.owner}'s plot` : `Plot ${p.id}`)]));
  const page = rows.slice(0, PAGE).map((r) => ({
    id: Number(r.id), plotId: r.plot_id, plot: labels.get(String(r.plot_id)) || `Plot ${r.plot_id}`, owner: r.owner || "Unknown", ownerXuid: r.owner_xuid || null,
    caption: r.caption || "", w: r.width, h: r.height, at: r.created_at, blockedUntil: r.blocked_until || null, blockedReason: r.blocked_reason || "",
  }));
  const out = { ok: true, photos: page, more: rows.length > PAGE };
  if (!before) {
    out.enabled = !(await photosPaused(sql));
    out.canSwitch = Boolean(user.owner || can(user, "admin_panel"));
    out.blocks = (await sql`
      SELECT b.xuid, p.gamertag, b.until, b.reason, b.created_at, u.username AS by_name
        FROM plot_photo_blocks b LEFT JOIN players p ON p.xuid = b.xuid LEFT JOIN users u ON u.id = b.by_user
       WHERE b.until > now() ORDER BY b.until`).map((b) => ({ xuid: b.xuid, name: b.gamertag || b.xuid, until: b.until, reason: b.reason, at: b.created_at, by: b.by_name || "" }));
  }
  return json(out, 200, { "Cache-Control": "no-store" });
}

// GET /api/panel/plot-photos/:id/image (staff can see every photo, even on hidden plots)
export async function image(request, env, ctx, url, params) {
  await requireMod(request, env);
  const [img] = await getDb(env)`SELECT mime, encode(data, 'base64') AS b64 FROM plot_photos WHERE id = ${Number(params.id) || 0}`;
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(img.b64.replace(/\s+/g, ""), "base64"), { headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
}

async function findPlayer(sql, body) {
  if (body.xuid) {
    const [p] = await sql`SELECT xuid, gamertag FROM players WHERE xuid = ${String(body.xuid)}`;
    if (p) return p;
  }
  const name = String(body.name || "").trim().slice(0, 40);
  if (!name) throw new HttpError(400, "Type the player's name.");
  const rows = await sql`
    SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${name})
    UNION SELECT p.xuid, p.gamertag FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE lower(u.username) = lower(${name})`;
  if (!rows.length) throw new HttpError(404, "No player or member has that name.");
  if (new Set(rows.map((r) => r.xuid)).size > 1) throw new HttpError(409, "More than one player matches. Use their exact gamertag.");
  return rows[0];
}

// A plot's photos and description, removed.
async function wipePlot(sql, plotId) {
  const gone = await sql`DELETE FROM plot_photos WHERE plot_id = ${String(plotId)} RETURNING id`;
  await sql`UPDATE plot_showcase SET caption = '', updated_at = now() WHERE plot_id = ${String(plotId)}`;
  return gone.length;
}

// POST /api/panel/plot-photos { action: "remove" | "remove-plot" | "clear-caption" | "block" | "unblock" | "switch", ... }
export async function act(request, env) {
  const user = await requireMod(request, env);
  const body = await readJson(request, 20_000);
  const sql = getDb(env);
  const action = String(body.action || "");

  if (action === "remove") {
    const [ph] = await sql`SELECT x.id, x.plot_id, s.owner_xuid FROM plot_photos x LEFT JOIN plot_showcase s ON s.plot_id = x.plot_id WHERE x.id = ${Number(body.id) || 0}`;
    if (!ph) throw new HttpError(404, "That photo is already gone.");
    await sql`DELETE FROM plot_photos WHERE id = ${ph.id}`;
    await sql`UPDATE plot_photos t SET position = r.rn - 1 FROM (SELECT id, row_number() OVER (ORDER BY position, id) AS rn FROM plot_photos WHERE plot_id = ${ph.plot_id}) r WHERE t.id = r.id`;
    await audit(sql, user, "remove", { plot: ph.plot_id, owner: ph.owner_xuid });
    if (ph.owner_xuid) await tell(env, sql, ph.owner_xuid, "A photo on your plot was removed", "A staff member removed a photo that didn't follow the rules. Please keep plot photos friendly.");
    return json({ ok: true, message: "Photo removed." });
  }

  if (action === "remove-plot" || action === "clear-caption") {
    const [pl] = await sql`SELECT plot_id, owner_xuid, caption FROM plot_showcase WHERE plot_id = ${String(body.plotId || "")}`;
    if (!pl) throw new HttpError(404, "That plot has nothing to remove.");
    if (action === "clear-caption") {
      await sql`UPDATE plot_showcase SET caption = '', updated_at = now() WHERE plot_id = ${pl.plot_id}`;
      await audit(sql, user, "clear-caption", { plot: pl.plot_id, owner: pl.owner_xuid });
      return json({ ok: true, message: "Description removed." });
    }
    const n = await wipePlot(sql, pl.plot_id);
    await audit(sql, user, "remove-plot", { plot: pl.plot_id, owner: pl.owner_xuid, photos: n });
    if (pl.owner_xuid) await tell(env, sql, pl.owner_xuid, "Your plot's photos were removed", "A staff member removed the photos and description from your plot because they didn't follow the rules.");
    return json({ ok: true, message: `Removed ${n} photo${n === 1 ? "" : "s"} and the description.` });
  }

  if (action === "block") {
    const who = await findPlayer(sql, body);
    const hours = Number(body.hours) === 0 || body.hours === "forever" ? FOREVER_HOURS : Math.min(FOREVER_HOURS, Math.max(1, Math.round(Number(body.hours) || 24)));
    const reason = String(body.reason || "").replace(/\s+/g, " ").trim().slice(0, 140);
    await sql`INSERT INTO plot_photo_blocks (xuid, until, reason, by_user) VALUES (${who.xuid}, now() + make_interval(hours => ${hours}), ${reason}, ${user.id})
              ON CONFLICT (xuid) DO UPDATE SET until = EXCLUDED.until, reason = EXCLUDED.reason, by_user = EXCLUDED.by_user, created_at = now()`;
    let removed = 0;
    if (body.removeAll) {
      for (const pl of await sql`SELECT plot_id FROM plot_showcase WHERE owner_xuid = ${who.xuid}`) removed += await wipePlot(sql, pl.plot_id);
    }
    await audit(sql, user, "block", { player: who.gamertag, hours, reason, removed });
    await tell(env, sql, who.xuid, "Plot photos paused", `You can't add plot photos ${words(hours)}.${reason ? ` Reason: ${reason}` : ""}`);
    return json({ ok: true, message: `${who.gamertag} can't add plot photos ${words(hours)}.${removed ? ` Removed ${removed} photo${removed === 1 ? "" : "s"}.` : ""}` });
  }

  if (action === "unblock") {
    const who = await findPlayer(sql, body);
    await sql`DELETE FROM plot_photo_blocks WHERE xuid = ${who.xuid}`;
    await audit(sql, user, "unblock", { player: who.gamertag });
    await tell(env, sql, who.xuid, "Plot photos are back", "You can add plot photos again.");
    return json({ ok: true, message: `${who.gamertag} can add plot photos again.` });
  }

  if (action === "switch") {
    if (!user.owner && !can(user, "admin_panel")) throw new HttpError(403, "Only admins can turn plot photos on or off for everyone.");
    const on = Boolean(body.on);
    if (on) await sql`DELETE FROM economy_config WHERE key = 'plotphotos_off'`;
    else await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('plotphotos_off', 'true'::jsonb, ${user.username}) ON CONFLICT (key) DO NOTHING`;
    await audit(sql, user, on ? "switch-on" : "switch-off", {});
    return json({ ok: true, enabled: on, message: on ? "Plot photos are on for everyone." : "Plot photos are paused for everyone. Nobody can add new ones until you turn them back on." });
  }

  throw new HttpError(400, "Unknown action.");
}
