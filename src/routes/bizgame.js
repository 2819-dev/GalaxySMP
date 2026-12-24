// The in-game Business menu (GalaxyLink /business): the plugin asks for a Galaxy Business page or action on behalf of
// a player who is in game, and we run the website's own route for them, so the game and the website follow the same
// rules (roles, limits, fees, the money checks with the game server).
//
// POST /api/plugin/biz { uuid, method: "GET" | "POST", path: "/api/stocks/12/manage", data: {...} }
//   -> whatever that route answers ({ ok, ... } or { ok: false, error })
//
// Only the paths in ALLOWED can be used. The player must have linked their account. The route runs with a session
// that lives for at most two minutes and is deleted straight after, so nothing shows up in "Signed-in devices".
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { randomToken, sha256 } from "../lib/crypto.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// [method, path pattern]
export const ALLOWED = [
  ["GET", /^\/api\/stocks$/],
  ["POST", /^\/api\/stocks$/],                                   // start a company
  ["GET", /^\/api\/stocks\/\d{1,12}$/],                          // company details
  ["GET", /^\/api\/stocks\/\d{1,12}\/manage$/],                  // Founder / Co-Founder page
  ["GET", /^\/api\/stocks\/\d{1,12}\/business$/],                // jobs, applications, team, news
  ["POST", /^\/api\/stocks\/\d{1,12}\/(buy|sell)$/],
  ["POST", /^\/api\/stocks\/\d{1,12}\/(employees|employees\/remove|payroll|autopay|invites)$/],
  ["POST", /^\/api\/stocks\/\d{1,12}\/(jobs\/apply|applications\/decide)$/],
  ["POST", /^\/api\/biz\/admin\/company$/],
  // industry (/business > Goods, Locations, Licenses; Find a job)
  ["GET", /^\/api\/industry\/(me|openings|wholesale|franchises)$/],
  ["GET", /^\/api\/industry\/\d{1,12}(\/public)?$/],
  ["POST", /^\/api\/industry\/permits$/],
  ["POST", /^\/api\/industry\/permits\/\d{1,12}\/withdraw$/],
  ["POST", /^\/api\/industry\/\d{1,12}\/(licenses|licenses\/renew|licenses\/withdraw|factories|wholesale|wholesale\/buy|branches|franchising|franchise\/apply|franchise\/decide|franchise\/end)$/],
  ["POST", /^\/api\/industry\/\d{1,12}\/(factories\/\d{1,12}\/(orders|close)|orders\/\d{1,12}\/cancel|wholesale\/\d{1,12}\/close|branches\/\d{1,12}\/close)$/],
  ["POST", /^\/api\/industry\/admin\/(licenses|permits)\/\d{1,12}$/],          // staff: the government (the route checks the rank)
  ["GET", /^\/api\/industry\/admin$/],                    // staff: change any company's settings (the route checks the rank)
  // the government (/government)
  ["GET", /^\/api\/government$/],
  ["GET", /^\/api\/government\/(me|business|business\/\d{1,12})$/],              // my ID and records, my companies' filings
  ["POST", /^\/api\/government\/business\/\d{1,12}\/(report|tax)$/],
  ["POST", /^\/api\/government\/filings\/\d{1,12}$/],
  ["GET", /^\/api\/government\/agencies\/\d{1,12}$/],
  ["GET", /^\/api\/government\/documents\/[A-Za-z]{2,5}-[A-Za-z0-9]{1,12}$/],
  ["POST", /^\/api\/government\/(agencies|laws|petitions|notices)$/],
  ["POST", /^\/api\/government\/agencies\/\d{1,12}(\/(head|services))?$/],
  ["POST", /^\/api\/government\/(services|jobs)\/\d{1,12}\/apply$/],
  ["POST", /^\/api\/government\/agencies\/\d{1,12}\/(team|team\/remove|payday)$/],
  ["POST", /^\/api\/government\/(requests|petitions|laws|applications)\/\d{1,12}$/],
  ["POST", /^\/api\/government\/laws\/\d{1,12}\/vote$/],
  // logos and pictures for Logo Signs (logosigns.py)
  ["GET", /^\/api\/biz\/designs$/],
  ["GET", /^\/api\/biz\/designs\/[a-z0-9-]{4,48}\/game$/],
  // Galaxy Bank (/bank in game)
  ["GET", /^\/api\/bank$/],
  ["GET", /^\/api\/bank\/company\/\d{1,12}$/],
  ["GET", /^\/api\/bank\/contracts$/],
  ["POST", /^\/api\/bank\/(deposit|withdraw|move|send|card|card\/pay|loans|switch|standing)$/],
  ["GET", /^\/api\/bank\/institutions$/],
  ["POST", /^\/api\/bank\/standing\/\d{1,12}\/cancel$/],
  ["POST", /^\/api\/bank\/institutions\/\d{1,12}\/(settings|products|invites)$/],
  ["POST", /^\/api\/bank\/loans\/\d{1,12}\/pay$/],
  ["POST", /^\/api\/bank\/mortgage(\/quote|\/\d{1,12}\/cancel)?$/],
  ["POST", /^\/api\/bank\/taxes\/\d{1,12}\/pay$/],
  ["POST", /^\/api\/bank\/company\/\d{1,12}\/(move|loan|bank)$/],
  ["POST", /^\/api\/bank\/contracts\/\d{1,12}\/(accept|submit|drop|review)$/],
  // build jobs: construction companies (/business > Build jobs)
  ["GET", /^\/api\/build(\?lite=1|\/\d{1,12})?$/],
  ["POST", /^\/api\/build$/],
  ["POST", /^\/api\/build\/\d{1,12}\/(cancel|plans|extend|end|leave|problem)$/],
  ["POST", /^\/api\/build\/\d{1,12}\/plans\/\d{1,12}\/(approve|changes|decline|withdraw)$/],
  // the phone (Phone item in game): Community and Camera apps (phone.js)
  ["GET", /^\/api\/phone\/community$/],
  ["GET", /^\/api\/phone\/community\/\d{1,12}$/],
  ["POST", /^\/api\/phone\/community\/\d{1,12}\/send$/],
  ["POST", /^\/api\/phone\/photo$/],
];

// Requests the game made for a player (only this file adds to it). Routes that only the game may use check it.
const gameRequests = new WeakSet();
export function fromGame(request) {
  return gameRequests.has(request);
}

// Where in the world the player is using the bank from (an ATM or a bank branch's counter), set only by the game server
// (the plugin sends it with the request). bank.js reads it for cash in and out. A website request never has one.
export const gamePlace = new WeakMap();
export function parsePlace(p) {
  if (!p || typeof p !== "object" || !["atm", "branch"].includes(p.kind)) return null;
  const bank = Math.floor(Number(p.bank) || 0);
  return { kind: p.kind, bank: bank > 0 ? bank : null };
}

export function allowed(method, path) {
  return ALLOWED.some(([m, re]) => m === method && re.test(path));
}

export async function pluginBiz(request, env, ctx, dispatch) {
  const { checkSecret } = await import("./plugin.js");   // (loaded here so tests can import ALLOWED without it)
  await checkSecret(request, env);
  const body = await readJson(request, 400_000);   // (a Camera photo is the largest thing sent)
  const method = body.method === "POST" ? "POST" : "GET";
  const path = String(body.path || "");
  if (!allowed(method, path)) throw new HttpError(400, "That isn't something the game can do here.");
  if (!UUID_RE.test(String(body.uuid || ""))) throw new HttpError(400, "Bad player.");
  const sql = getDb(env);
  const [u] = await sql`SELECT id, banned FROM users WHERE mc_uuid = ${body.uuid}::uuid AND NOT is_bot`;
  if (!u) return json({ ok: false, linked: false, error: "Link your account first: open /menu and pick Link Account, then come back." });
  if (u.banned) return json({ ok: false, error: "Your account has been banned." });

  const token = randomToken(32);
  const hash = await sha256(token);
  await sql`INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES (${hash}, ${u.id}, now() + interval '2 minutes', 'GalaxySMP game')`;
  try {
    const url = new URL(path, new URL(request.url).origin);
    const inner = new Request(url, {
      method,
      headers: { Cookie: `gsmp_session=${token}`, "Content-Type": "application/json", "User-Agent": "GalaxySMP game" },
      body: method === "POST" ? JSON.stringify(body.data && typeof body.data === "object" ? body.data : {}) : undefined,
    });
    gameRequests.add(inner);
    const place = parsePlace(body.place);
    if (place) gamePlace.set(inner, place);
    const res = await dispatch(inner, env, ctx, url);
    const data = await res.json().catch(() => ({}));
    // errors come back as { ok: false, error } with an HTTP status; the plugin only needs the words
    return json(res.ok ? data : { ok: false, error: data.error || "Something went wrong. Please try again." });
  } finally {
    await sql`DELETE FROM sessions WHERE token_hash = ${hash}`.catch(() => {});
  }
}
