// The server console (galaxymc.us/console, owner only): live log, commands, start/stop/restart, installing plugins and
// add-ons, economy copies, Xbox Broadcast. It talks to a helper on the game server's machine through the ServerConsole
// Durable Object, not to the GalaxyLink plugin, so it works while the game server is off.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { randomToken } from "../lib/crypto.js";
import { buildReport } from "../lib/serverreport.js";
import { requireOwner } from "./servercontrol.js";

const stub = (env) => env.CONSOLE.get(env.CONSOLE.idFromName("main"));
const ask = (env, path, body) => stub(env).fetch(`https://console${path}`, { method: "POST", body: JSON.stringify(body || {}) });
export const askConsole = async (env, path, body) => (await ask(env, path, body)).json();
const PREFIX = "console/";       // uploads wait here (private bucket) until the server has fetched them
const MAX_UPLOAD = 95 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{20,64}$/;

// The helper checks everything again; this list keeps anything else from being passed on.
const ACTIONS = new Set(["cmd", "start", "stop", "restart", "cancel", "check", "plugin", "plugin_back", "addon", "db_save", "db_restore",
  "db_fix", "endstone", "tools", "xbox", "xbox_power", "xbox_quiet", "self_update", "old_files_remove",
  "file_list", "file_open", "file_write", "file_mkdir", "file_move", "file_delete", "file_restore", "file_put", "file_get"]);
const QUIET = new Set(["file_list"]);          // looking around isn't recorded

// Only our own page may do this (files.galaxymc.us and other addresses share the site's domain, so cookies alone aren't enough).
export function sameSite(request, url) {
  if (request.headers.get("Origin") !== url.origin) throw new HttpError(403, "Open the console at galaxymc.us/console.");
}
const log = (sql, user, action, details = {}) => sql`INSERT INTO audit_log (actor_id, action, details) VALUES (${user.id}, ${`console.${action}`}, ${JSON.stringify(details)}::jsonb)`;

// GET /api/console/ws: the live log and status (the page only listens; buttons use /action)
export async function watch(request, env, ctx, url) {
  if (request.headers.get("Upgrade") !== "websocket") throw new HttpError(426, "Expected a WebSocket.");
  sameSite(request, url);
  await requireOwner(request, env);
  return stub(env).fetch("https://console/watch", { headers: { Upgrade: "websocket" } });
}

// POST /api/console/link -> the one command that links the server
export async function link(request, env) {
  sameSite(request, new URL(request.url));
  const user = await requireOwner(request, env);
  const r = await (await ask(env, "/link")).json();
  await log(getDb(env), user, "link");
  return json({ ok: true, until: r.until, command: `curl -fsSL https://galaxymc.us/console/install | sudo bash -s -- ${r.code}` });
}

// POST /api/console/unlink
export async function unlink(request, env) {
  sameSite(request, new URL(request.url));
  const user = await requireOwner(request, env);
  await ask(env, "/unlink");
  await log(getDb(env), user, "unlink");
  return json({ ok: true, message: "Unlinked. The website can't control the server any more." });
}

// POST /api/console/action { action, args }
export async function action(request, env) {
  sameSite(request, new URL(request.url));
  const user = await requireOwner(request, env);
  const b = await readJson(request, 3_000_000);     // a text file being saved can be 400 KB
  if (!ACTIONS.has(b.action)) throw new HttpError(400, "Unknown action.");
  const args = b.args && typeof b.args === "object" ? b.args : {};
  // staff can read the audit log, so only the command's first word goes there
  const details = b.action === "cmd" ? { command: String(args.text || "").trim().split(/\s+/)[0].slice(0, 40) } : args.name ? { name: String(args.name).slice(0, 120) }
    : args.path ? { path: String(args.path).slice(0, 200), ...(args.to ? { to: String(args.to).slice(0, 200) } : {}) } : {};
  if (!QUIET.has(b.action)) await log(getDb(env), user, b.action, details);
  const res = await ask(env, "/do", { action: b.action, args });
  const r = await res.json();
  if (!r.ok) throw new HttpError(res.status, r.error);
  return json(r);
}

// Files travel in parts ("console/<id>.<part>"), so big ones fit through the website's request limit.
const partKey = (id, part) => {
  const n = Number(part || 0);
  if (!ID.test(id || "") || !Number.isInteger(n) || n < 0 || n > 200) throw new HttpError(400, "Bad file.");
  return `${PREFIX}${id}.${n}`;
};
async function savePart(request, env, key) {
  if (!env.RECORDINGS) throw new HttpError(503, "Storage isn't set up on the website.");
  const size = Number(request.headers.get("Content-Length") || 0);
  if (size > MAX_UPLOAD) throw new HttpError(413, "That part is too big.");
  await env.RECORDINGS.put(key, size ? request.body : new Uint8Array(0));
}
// Leftovers (an upload that was given up, a download that was made) go after 6 hours.
export async function cleanUp(env) {
  if (!env.RECORDINGS) return;
  const old = await env.RECORDINGS.list({ prefix: PREFIX });
  const keys = old.objects.filter((o) => Date.now() - o.uploaded.getTime() > 6 * 3600e3).map((o) => o.key);
  if (keys.length) await env.RECORDINGS.delete(keys);
}

// Every 5 minutes: the private server report (one row, no public page shows it). Nothing is saved until a server is linked.
export async function saveReport(env) {
  const { link: l, snap } = await (await ask(env, "/report")).json();
  if (!l.linked) return;
  const report = JSON.stringify(buildReport(l, snap));
  await getDb(env)`INSERT INTO server_report (id, at, report) VALUES (1, now(), ${report}::jsonb) ON CONFLICT (id) DO UPDATE SET at = now(), report = EXCLUDED.report`;
}

// PUT /api/console/upload?id=&part= (raw bytes) -> { file }. The first part has no id and gets one.
export async function upload(request, env, ctx, url) {
  sameSite(request, url);
  await requireOwner(request, env);
  const id = url.searchParams.get("id");
  if (!id) ctx.waitUntil(cleanUp(env).catch(() => {}));
  const file = id || randomToken(24);
  await savePart(request, env, partKey(file, url.searchParams.get("part")));
  return json({ ok: true, file });
}

// GET /api/console/download?id=&parts=&name=: a file the helper has sent here
export async function download(request, env, ctx, url) {
  await requireOwner(request, env);
  const id = url.searchParams.get("id"), parts = Number(url.searchParams.get("parts"));
  if (!Number.isInteger(parts) || parts < 1 || parts > 200) throw new HttpError(400, "Bad file.");
  const heads = await Promise.all(Array.from({ length: parts }, (_, n) => env.RECORDINGS.head(partKey(id, n))));
  if (heads.some((o) => !o)) throw new HttpError(404, "That download is too old. Get the file again in the console.");
  const { readable, writable } = new FixedLengthStream(heads.reduce((n, o) => n + o.size, 0));
  ctx.waitUntil((async () => {
    try {
      for (const o of heads) if (o.size) await (await env.RECORDINGS.get(o.key)).body.pipeTo(writable, { preventClose: true });
      await writable.close();
    } catch (e) { await writable.abort(e).catch(() => {}); }
  })());
  const name = (url.searchParams.get("name") || "file").replace(/[\u0000-\u001f"\\/]/g, "_").slice(0, 200);
  return new Response(readable, { headers: { "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
    "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}` } });
}

// ---------- from the helper on the server ----------
// GET /api/plugin/console/ws
export async function agentConnect(request, env) {
  if (request.headers.get("Upgrade") !== "websocket") throw new HttpError(426, "Expected a WebSocket.");
  return stub(env).fetch("https://console/agent", { headers: { Upgrade: "websocket", Authorization: request.headers.get("Authorization") || "" } });
}

// POST /api/plugin/console/pair { code } -> { token }
export async function pair(request, env) {
  const b = await readJson(request, 1024);
  const res = await ask(env, "/pair", { code: String(b.code || "").slice(0, 40) });
  return json(await res.json(), res.status);
}

async function fromHelper(request, env) {
  const ok = await stub(env).fetch("https://console/token", { headers: { Authorization: request.headers.get("Authorization") || "" } }).then((r) => r.json());
  if (!ok.ok) throw new HttpError(401, "This server isn't linked.");
}

// GET /api/plugin/console/file?id=&part=: an upload on its way to the server
export async function file(request, env, ctx, url) {
  await fromHelper(request, env);
  const obj = await env.RECORDINGS.get(partKey(url.searchParams.get("id"), url.searchParams.get("part")));
  if (!obj) throw new HttpError(404, "That upload isn't there any more. Upload it again.");
  return new Response(obj.body, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(obj.size), "Cache-Control": "no-store" } });
}

// PUT /api/plugin/console/file?id=&part=: a download on its way to the owner
export async function fileIn(request, env, ctx, url) {
  await fromHelper(request, env);
  await savePart(request, env, partKey(url.searchParams.get("id"), url.searchParams.get("part")));
  return json({ ok: true });
}

// DELETE /api/plugin/console/file?id=: the server has the upload now
export async function fileDone(request, env, ctx, url) {
  await fromHelper(request, env);
  const id = url.searchParams.get("id");
  partKey(id, 0);
  const all = await env.RECORDINGS.list({ prefix: `${PREFIX}${id}.` });
  if (all.objects.length) await env.RECORDINGS.delete(all.objects.map((o) => o.key));
  return json({ ok: true });
}
