// Live server map (galaxymc.us/map). The plugin sends the colour of the top block of each column,
// 16 x 16 per chunk (and, from plugin 2.42, its height for the 3D view); we keep them and serve 256 x 256
// block regions as raw RGBA (and raw heights) for the page to draw.
// Who is online (and where) and the markers (spawn, plots, shops) come live from the plugin.
import { Buffer } from "node:buffer";
import { requireUser } from "../lib/auth.js";
import { getDb } from "../lib/db.js";
import { json } from "../lib/http.js";
import { voiceStub } from "./voice.js";

const REGION = 16; // chunks per region side (256 blocks)

// From the plugin (through the voice hub): store drawn chunks.
export async function recordChunks(env, msg) {
  const chunks = (Array.isArray(msg.chunks) ? msg.chunks : []).slice(0, 64).filter((c) =>
    Number.isInteger(c.cx) && Number.isInteger(c.cz) && Math.abs(c.cx) < 2e6 && Math.abs(c.cz) < 2e6 && typeof c.rgb === "string" && c.rgb.length === 1024);
  if (!chunks.length) return;
  const sql = getDb(env);
  // heights: 256 x uint16 (512 bytes = 684 base64 characters); older plugins don't send them
  const h = (c) => (typeof c.h === "string" && c.h.length === 684 ? c.h : null);
  await sql.transaction(chunks.map((c) => sql`
    INSERT INTO map_chunks (dim, cx, cz, rgb, heights, updated_at) VALUES ('overworld', ${c.cx}, ${c.cz}, decode(${c.rgb}, 'base64'), decode(${h(c)}, 'base64'), now())
    ON CONFLICT (dim, cx, cz) DO UPDATE SET rgb = EXCLUDED.rgb, heights = coalesce(EXCLUDED.heights, map_chunks.heights), updated_at = now()`));
}

// ---------- Redraw the whole map (Control Panel > Overview) ----------
// The server walks through every chunk the map already has (never exploring new land) and draws it again with the
// current look. economy_config 'map_redraw' = { on, since, by, doneAt, skipped }: a chunk still needs redrawing while
// its updated_at is before `since`, so a stopped or interrupted redraw picks up where it left off.
export async function redrawState(sql) {
  const [row] = await sql`SELECT value FROM economy_config WHERE key = 'map_redraw'`;
  const v = row?.value && typeof row.value === "object" ? row.value : {};
  return { on: v.on === true, since: typeof v.since === "string" ? v.since : null, by: v.by || null, doneAt: v.doneAt || null, skipped: Number(v.skipped) || 0 };
}

export async function saveRedraw(sql, value, by) {
  await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('map_redraw', ${JSON.stringify(value)}::jsonb, ${by || "system"})
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`;
}

// How many chunks are still waiting (and how many there are).
export async function redrawProgress(sql, since) {
  if (!since) return { left: 0, total: 0 };
  const [r] = await sql`SELECT count(*)::int AS total, (count(*) FILTER (WHERE updated_at < ${since}::timestamptz))::int AS left FROM map_chunks WHERE dim = 'overworld'`;
  return { left: r.left, total: r.total };
}

// The plugin asks for the next chunks to redraw: { after: [a, b, c, d] } = where it stopped (nothing = from the start).
// They come in tidy order (4 x 4 chunk blocks), so the server loads neighbours together and walks the map once.
export async function redrawTodo(env, msg) {
  const sql = getDb(env);
  const st = await redrawState(sql);
  if (!st.on || !st.since) return { type: "map_todo", chunks: [], done: true };
  const a = Array.isArray(msg.after) && msg.after.length === 4 && msg.after.every((n) => Number.isInteger(n) && Math.abs(n) < 1e7) ? msg.after : [-1e7, -1e7, -1e7, -1e7];
  const rows = await sql`
    SELECT cx, cz, floor(cx::numeric / 4)::int AS bx, floor(cz::numeric / 4)::int AS bz FROM map_chunks
     WHERE dim = 'overworld' AND updated_at < ${st.since}::timestamptz
       AND (floor(cx::numeric / 4)::int, floor(cz::numeric / 4)::int, cx, cz) > (${a[0]}, ${a[1]}, ${a[2]}, ${a[3]})
     ORDER BY 3, 4, 1, 2 LIMIT 240`;
  const last = rows[rows.length - 1];
  return { type: "map_todo", chunks: rows.map((r) => [r.cx, r.cz]), after: last ? [last.bx, last.bz, last.cx, last.cz] : a, done: rows.length === 0 };
}

// The plugin reached the end: how many it drew and how many it couldn't (not loadable).
export async function redrawFinished(env, msg) {
  const sql = getDb(env);
  const st = await redrawState(sql);
  if (!st.on) return;
  const { left } = await redrawProgress(sql, st.since);
  await saveRedraw(sql, { on: false, since: st.since, by: st.by, doneAt: new Date().toISOString(), skipped: left }, "server");
  await sql`INSERT INTO audit_log (actor_id, action, details) VALUES (NULL, 'map.redraw.done', ${JSON.stringify({ skipped: left, drawn: Number(msg.drawn) || 0 })}::jsonb)`;
}

// GET /api/map/info: which regions have land, and the live players + markers.
export async function mapInfo(request, env) {
  const sql = getDb(env);
  const [on] = await sql`SELECT value FROM economy_config WHERE key = 'map_enabled'`;
  if (on?.value !== true) return json({ ok: true, enabled: false }, 200, { "Cache-Control": "no-store" });
  const user = await requireUser(request, env);  // the map shows where players are: members only
  const [regions, live] = await Promise.all([
    sql`SELECT floor(cx::numeric / ${REGION})::int AS rx, floor(cz::numeric / ${REGION})::int AS rz, count(*)::int AS n, extract(epoch FROM max(updated_at))::bigint AS at
          FROM map_chunks WHERE dim = 'overworld' GROUP BY 1, 2`,
    voiceStub(env).fetch("https://voice/internal/map").then((r) => r.json()).catch(() => ({})),
  ]);
  return json({
    ok: true, enabled: true, regionSize: REGION * 16,
    regions: regions.map((r) => ({ rx: r.rx, rz: r.rz, chunks: r.n, v: Number(r.at) })),
    players: live.players || [], playersAt: live.playersAt || null,
    markers: live.markers || [], plots: await (await import("./plotshow.js")).visiblePlots(sql, user, live.plots || []),
    ...(await (await import("./mapplaces.js")).mapPlaces(sql, user)),
    streets: await (await import("./streets.js")).mapStreets(sql),
  }, 200, { "Cache-Control": "no-store" });
}

// GET /api/map/region/:rx/:rz  → 256 x 256 RGBA (transparent where nothing is drawn yet)
export async function mapRegion(request, env, ctx, url, params) {
  await requireUser(request, env);
  const rx = Number(params.rx), rz = Number(params.rz);
  if (!Number.isInteger(rx) || !Number.isInteger(rz) || Math.abs(rx) > 1e5 || Math.abs(rz) > 1e5) return new Response("Bad region", { status: 400 });
  const sql = getDb(env);
  const rows = await sql`
    SELECT cx, cz, encode(rgb, 'base64') AS b64 FROM map_chunks
     WHERE dim = 'overworld' AND cx BETWEEN ${rx * REGION} AND ${rx * REGION + REGION - 1} AND cz BETWEEN ${rz * REGION} AND ${rz * REGION + REGION - 1}`;
  const size = REGION * 16;
  const out = new Uint8Array(size * size * 4);
  for (const r of rows) {
    const rgb = Buffer.from(r.b64, "base64");
    if (rgb.length !== 768) continue;
    const ox = (r.cx - rx * REGION) * 16, oz = (r.cz - rz * REGION) * 16;
    for (let j = 0; j < 16; j++) {
      for (let i = 0; i < 16; i++) {
        const s = (j * 16 + i) * 3, d = ((oz + j) * size + ox + i) * 4;
        if (rgb[s] === 0 && rgb[s + 1] === 0 && rgb[s + 2] === 0) continue;
        out[d] = rgb[s]; out[d + 1] = rgb[s + 1]; out[d + 2] = rgb[s + 2]; out[d + 3] = 255;
      }
    }
  }
  // The page adds ?v=<last update>, so a region can be cached until it changes.
  return new Response(out, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": url.searchParams.get("v") ? "private, max-age=86400" : "no-store" } });
}

// GET /api/map/heights/:rx/:rz  → 256 x 256 uint16 little-endian (top block y + 65; 0 = not mapped in 3D yet)
export async function mapHeights(request, env, ctx, url, params) {
  await requireUser(request, env);
  const rx = Number(params.rx), rz = Number(params.rz);
  if (!Number.isInteger(rx) || !Number.isInteger(rz) || Math.abs(rx) > 1e5 || Math.abs(rz) > 1e5) return new Response("Bad region", { status: 400 });
  const rows = await getDb(env)`
    SELECT cx, cz, encode(heights, 'base64') AS b64 FROM map_chunks
     WHERE dim = 'overworld' AND heights IS NOT NULL
       AND cx BETWEEN ${rx * REGION} AND ${rx * REGION + REGION - 1} AND cz BETWEEN ${rz * REGION} AND ${rz * REGION + REGION - 1}`;
  const size = REGION * 16;
  const out = new Uint8Array(size * size * 2);
  for (const r of rows) {
    const hb = Buffer.from(r.b64, "base64");
    if (hb.length !== 512) continue;
    const ox = (r.cx - rx * REGION) * 16, oz = (r.cz - rz * REGION) * 16;
    for (let j = 0; j < 16; j++) {
      const d = ((oz + j) * size + ox) * 2;
      out.set(hb.subarray(j * 32, j * 32 + 32), d);
    }
  }
  return new Response(out, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": url.searchParams.get("v") ? "private, max-age=86400" : "no-store" } });
}

// POST /api/plugin/map-image { x, z, zoom } (from the plugin, for the /map item): 128 x 128 RGB centered on (x, z),
// zoom = blocks per pixel (1, 2 or 4). Land nobody has explored yet is plain map paper.
const PAPER = [214, 190, 150];
export async function pluginMapImage(request, env) {
  const { checkPlugin } = await import("./ranks.js");
  await checkPlugin(request, env);
  const { readJson } = await import("../lib/http.js");
  const b = await readJson(request);
  const zoom = [1, 2, 4].includes(Number(b.zoom)) ? Number(b.zoom) : 2;
  const x = Math.round(Number(b.x)), z = Math.round(Number(b.z));
  if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 3e7 || Math.abs(z) > 3e7) return json({ ok: false, error: "Bad position." });
  const sql = getDb(env);
  const [on] = await sql`SELECT value FROM economy_config WHERE key = 'map_enabled'`;
  if (on?.value !== true) return json({ ok: false, error: "The map isn't open yet." });
  const size = 128;
  const x0 = Math.floor((x - (size / 2) * zoom) / zoom) * zoom, z0 = Math.floor((z - (size / 2) * zoom) / zoom) * zoom;
  const span = size * zoom;
  const cx0 = Math.floor(x0 / 16), cz0 = Math.floor(z0 / 16);
  const cx1 = Math.floor((x0 + span - 1) / 16), cz1 = Math.floor((z0 + span - 1) / 16);
  const rows = await sql`
    SELECT cx, cz, encode(rgb, 'base64') AS b64 FROM map_chunks
     WHERE dim = 'overworld' AND cx BETWEEN ${cx0} AND ${cx1} AND cz BETWEEN ${cz0} AND ${cz1}`;
  const chunks = new Map(rows.map((r) => [`${r.cx},${r.cz}`, Buffer.from(r.b64, "base64")]));
  const out = new Uint8Array(size * size * 3);
  for (let pz = 0; pz < size; pz++) {
    const bz = z0 + pz * zoom, cz = Math.floor(bz / 16), j = bz - cz * 16;
    for (let px = 0; px < size; px++) {
      const bx = x0 + px * zoom, cx = Math.floor(bx / 16), i = bx - cx * 16;
      const rgb = chunks.get(`${cx},${cz}`);
      const d = (pz * size + px) * 3;
      const s = (j * 16 + i) * 3;
      if (rgb && rgb.length === 768 && (rgb[s] || rgb[s + 1] || rgb[s + 2])) {
        out[d] = rgb[s]; out[d + 1] = rgb[s + 1]; out[d + 2] = rgb[s + 2];
      } else {
        out[d] = PAPER[0]; out[d + 1] = PAPER[1]; out[d + 2] = PAPER[2];
      }
    }
  }
  return json({ ok: true, x0, z0, zoom, chunks: rows.length, rgb: Buffer.from(out).toString("base64") });
}

// POST /api/map/visit { kind: "plot" | "warp", ref }: teleports you there in game (now if you're online, or the next time you join)
export async function mapVisit(request, env) {
  const { readJson, HttpError } = await import("../lib/http.js");
  const { limit } = await import("../lib/ratelimit.js");
  const user = await requireUser(request, env);
  if (user.banned) throw new HttpError(403, "Your account has been banned.");
  await limit(env, "AUTH_LIMITER", `visit:${user.id}`);
  const b = await readJson(request);
  if (!["plot", "warp", "spot"].includes(b.kind) || !String(b.ref ?? "").trim()) throw new HttpError(400, "Pick a place to visit.");
  if (b.kind === "spot") {   // a town, business, landmark or player place on the map (never any other spot: that would be a free teleport)
    const [x, z] = String(b.ref).split(",").map(Number);
    const sql = getDb(env);
    const [ok] = await sql`SELECT 1 FROM map_places WHERE removed_at IS NULL AND x = ${Math.round(x) || 0} AND z = ${Math.round(z) || 0}
                           UNION ALL SELECT 1 FROM towns t JOIN town_plots tp ON tp.town_id = t.id GROUP BY t.id HAVING round(avg(tp.x)) = ${Math.round(x) || 0} AND round(avg(tp.z)) = ${Math.round(z) || 0} LIMIT 1`;
    if (!ok) throw new HttpError(404, "That place isn't on the map any more.");
    b.ref = `${Math.round(x)},${Math.round(z)}`;
  }
  const [p] = await getDb(env)`SELECT p.xuid FROM users u JOIN players p ON p.uuid = u.mc_uuid WHERE u.id = ${user.id}`;
  if (!p) throw new HttpError(400, "Link your Minecraft account first (Account > Link), so we know which player to teleport.");
  const a = await voiceStub(env).fetch("https://voice/internal/ask", { method: "POST",
    body: JSON.stringify({ type: "visit", xuid: String(p.xuid), kind: b.kind, ref: String(b.ref).slice(0, 40) }) })
    .then((r) => r.json()).catch(() => ({ ok: false, message: "The server is offline right now. Try again when it's up." }));
  if (!a.ok) throw new HttpError(409, a.message || "That didn't work.");
  return json({ ok: true, now: Boolean(a.now), message: a.message });
}
