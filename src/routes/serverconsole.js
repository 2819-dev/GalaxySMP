// The server console (galaxymc.us/console, owner only): live log, commands, start/stop/restart, installing plugins and
// add-ons, economy copies, Xbox Broadcast. It talks to a helper on the game server's machine through the ServerConsole
// Durable Object, not to the GalaxyLink plugin, so it works while the game server is off.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { randomToken } from "../lib/crypto.js";
import { requireOwner } from "./servercontrol.js";

const stub = (env) => env.CONSOLE.get(env.CONSOLE.idFromName("main"));
const ask = (env, path, body) => stub(env).fetch(`https://console${path}`, { method: "POST", body: JSON.stringify(body || {}) });
const PREFIX = "console/";       // uploads wait here (private bucket) until the server has fetched them
const MAX_UPLOAD = 95 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{20,64}$/;

// The helper checks everything again; this list keeps anything else from being passed on.
const ACTIONS = new Set(["cmd", "start", "stop", "restart", "cancel", "check", "plugin", "plugin_back", "addon", "db_save", "db_restore",
  "db_fix", "endstone", "tools", "xbox", "xbox_power", "self_update"]);

// Only our own page may do this (files.galaxymc.us and other addresses share the site's domain, so cookies alone aren't enough).
function sameSite(request, url) {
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
  const b = await readJson(request);
  if (!ACTIONS.has(b.action)) throw new HttpError(400, "Unknown action.");
  const args = b.args && typeof b.args === "object" ? b.args : {};
  // staff can read the audit log, so only the command's first word goes there
  const details = b.action === "cmd" ? { command: String(args.text || "").trim().split(/\s+/)[0].slice(0, 40) } : args.name ? { name: String(args.name).slice(0, 120) } : {};
  await log(getDb(env), user, b.action, details);
  const res = await ask(env, "/do", { action: b.action, args });
  const r = await res.json();
  if (!r.ok) throw new HttpError(res.status, r.error);
  return json(r);
}

// PUT /api/console/upload (raw bytes) -> { file }
export async function upload(request, env, ctx, url) {
  sameSite(request, url);
  await requireOwner(request, env);
  if (!env.RECORDINGS) throw new HttpError(503, "Storage isn't set up on the website.");
  const size = Number(request.headers.get("Content-Length"));
  if (!size || !request.body) throw new HttpError(400, "That file is empty.");
  if (size > MAX_UPLOAD) throw new HttpError(413, "That file is too big (95 MB at most). Use Files for bigger ones.");
  const old = await env.RECORDINGS.list({ prefix: PREFIX });
  for (const o of old.objects) if (Date.now() - o.uploaded.getTime() > 3600e3) await env.RECORDINGS.delete(o.key).catch(() => {});
  const file = randomToken(24);
  await env.RECORDINGS.put(PREFIX + file, request.body);
  return json({ ok: true, file });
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

// GET /api/plugin/console/file?id=
export async function file(request, env, ctx, url) {
  const ok = await stub(env).fetch("https://console/token", { headers: { Authorization: request.headers.get("Authorization") || "" } }).then((r) => r.json());
  if (!ok.ok) throw new HttpError(401, "This server isn't linked.");
  const id = url.searchParams.get("id") || "";
  const obj = ID.test(id) ? await env.RECORDINGS.get(PREFIX + id) : null;
  if (!obj) throw new HttpError(404, "That upload isn't there any more. Upload it again.");
  return new Response(obj.body, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(obj.size), "Cache-Control": "no-store" } });
}
