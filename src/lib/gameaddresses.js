// The streets and addresses that exist in the game, kept in economy_config 'game_streets' (sent by the plugin, see
// routes/streets.js). The chat filter blocks street addresses as personal information; it lets just these through.
import { addressKey } from "../../public/js/addresses.js";

const TTL = 60_000;
let state = { at: 0, version: null, keys: new Set(), streets: new Set(), data: { streets: [], addresses: [] } };

export const gameAddresses = () => state;

export function setGameAddresses(data, version = null) {
  const addresses = Array.isArray(data?.addresses) ? data.addresses : [], streets = Array.isArray(data?.streets) ? data.streets : [];
  const keys = new Set(addresses.map((r) => addressKey(r.a)));
  state = { at: Date.now(), version, keys, data: { streets, addresses },
    streets: new Set([...streets.map((s) => addressKey(s.name)), ...[...keys].map((k) => k.replace(/^\d+ /, ""))]) };
}

// Reads them again when they're older than a minute (and only downloads them when they changed). A failed read keeps the old ones.
let reading = null;
export function refreshGameAddresses(sql) {
  if (Date.now() - state.at < TTL) return Promise.resolve(state);
  reading ||= read(sql).finally(() => { reading = null; });
  return reading;
}
async function read(sql) {
  try {
    const [row] = await sql`SELECT updated_at::text AS v, CASE WHEN updated_at::text IS DISTINCT FROM ${state.version}::text THEN value END AS value
                              FROM economy_config WHERE key = 'game_streets'`;
    if (row?.value) setGameAddresses(row.value, row.v);
  } catch (e) { console.error("game addresses failed", e); }
  state.at = Date.now();
  return state;
}
