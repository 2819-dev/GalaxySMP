// Streets and addresses of the game on the website: the map draws the streets, finds an address you type, and chat turns
// addresses into links to the map. The plugin (streets.py) sends them through the voice hub whenever they change.
// Unlisted addresses come without a location; they only exist here so the chat filter knows them.
import { getDb } from "../lib/db.js";
import { json, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { refreshGameAddresses } from "../lib/gameaddresses.js";
import { findAddresses, addressKey } from "../../public/js/addresses.js";

const int = (v) => Math.max(-3e7, Math.min(3e7, Math.round(Number(v)) || 0));

export function clean(msg) {
  const str = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f§]/g, "").slice(0, n);
  return {
    streets: (Array.isArray(msg.streets) ? msg.streets : []).slice(0, 500)
      .map((s) => ({ name: str(s?.name, 32), pts: (Array.isArray(s?.pts) ? s.pts : []).slice(0, 100).filter(Array.isArray).map((p) => [int(p[0]), int(p[1])]) }))
      .filter((s) => s.name && s.pts.length),
    addresses: (Array.isArray(msg.addresses) ? msg.addresses : []).slice(0, 5000).filter((r) => /^\d{1,5} \S/.test(String(r?.a ?? "")))
      .map((r) => ({ a: str(r.a, 40), u: str(r.u, 4), ...(r.x != null && r.z != null ? { x: int(r.x), z: int(r.z), l: str(r.l, 40), p: r.p === true } : {}) })),
  };
}

export async function fromGame(env, msg) {
  const value = JSON.stringify(clean(msg));
  await getDb(env)`INSERT INTO economy_config (key, value, updated_by) VALUES ('game_streets', ${value}::jsonb, 'server')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'server' WHERE economy_config.value IS DISTINCT FROM EXCLUDED.value`;
}

// For GET /api/map/info
export const mapStreets = async (sql) => (await refreshGameAddresses(sql)).data.streets;

// GET /api/map/addresses: the names only, so chat can link them.
export async function addressList(request, env) {
  await requireUser(request, env);
  const { data } = await refreshGameAddresses(getDb(env));
  return json({ ok: true, addresses: [...new Set(data.addresses.filter((r) => r.x != null).map((r) => r.a))] }, 200, { "Cache-Control": "private, max-age=60" });
}

// GET /api/map/address?q=123 Galaxy Ave, Apt 2 (or a street's name)
export async function findAddress(request, env, ctx, url) {
  await requireUser(request, env);
  const sql = getDb(env);
  const [on] = await sql`SELECT value FROM economy_config WHERE key = 'map_enabled'`;
  if (on?.value !== true) throw new HttpError(403, "The map is switched off right now.");
  const q = String(url.searchParams.get("q") || "").slice(0, 80);
  const { data } = await refreshGameAddresses(sql);
  const placed = data.addresses.filter((r) => r.x != null);
  const [hit] = findAddresses(q, new Set(placed.map((r) => addressKey(r.a))));
  if (hit) {
    const rows = placed.filter((r) => addressKey(r.a) === hit.key);
    const r = rows.find((x) => hit.unit && x.u.toUpperCase() === hit.unit) || rows[0];
    return json({ ok: true, address: `${r.a}${hit.unit && r.u.toUpperCase() === hit.unit ? `, Apt ${r.u}` : ""}`, x: r.x, z: r.z, label: r.p ? r.l : "" }, 200, { "Cache-Control": "no-store" });
  }
  const [street] = findAddresses(`1 ${q}`, new Set(data.streets.map((s) => `1 ${addressKey(s.name)}`)));
  const s = street && data.streets.find((x) => `1 ${addressKey(x.name)}` === street.key);
  if (s && !/^\s*\d+\s/.test(q)) {
    const p = s.pts[Math.floor(s.pts.length / 2)];
    return json({ ok: true, address: s.name, x: p[0], z: p[1], label: "Street" }, 200, { "Cache-Control": "no-store" });
  }
  throw new HttpError(404, "The map doesn't know that address. Check the house number and the street name.");
}
