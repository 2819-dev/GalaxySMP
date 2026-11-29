#!/usr/bin/env node
// Turns the GalaxySMP rank rows from the database into the snapshot an add-on carries (ranks.json).
//
//   node export_ranks.mjs --rows rows.json [--plan-priority '{"pro":30,"plus":35}'] --out ranks.json
//
// rows.json is what this returns (one row per player who has a rank or a Galaxy+/Pro+ plan):
//   SELECT p.gamertag, rk.name AS rank_name, rk.prefix AS rank_prefix, rk.color AS rank_color, rk.icon AS rank_icon,
//          rk.gradient AS rank_gradient, rk.position AS rank_position, rk.priority AS rank_priority, sub.plan
//     FROM players p LEFT JOIN player_top_rank pr ON pr.xuid = p.xuid LEFT JOIN ranks rk ON rk.id = pr.rank_id
//     LEFT JOIN LATERAL (SELECT plan FROM subscriptions WHERE xuid = p.xuid AND (expires_at IS NULL OR expires_at > now())
//                         ORDER BY expires_at DESC NULLS FIRST LIMIT 1) sub ON true
//    WHERE rk.id IS NOT NULL OR sub.plan IS NOT NULL
//
// The choice between a player's rank and their plan tag is the website's own rule (displayRank in src/routes/ranks.js, the one
// the Network Server sync uses): the plan's tag shows when its priority number is lower than the rank's.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const PLANS = JSON.parse(readFileSync(join(here, "../../endstone-plugin/src/endstone_galaxylink/plans.json"), "utf8"));
const DEFAULT_PLAN_PRIORITY = { pro: 50, plus: 60 };   // as in src/routes/ranks.js

export const normalizeName = (name) => String(name ?? "").toLowerCase().replace(/\s+/g, " ").trim();

export function displayRank(rank, plan, planPriority) {
  const tag = plan && PLANS[plan] && PLANS[plan].tag;
  if (!tag) return rank;
  const planRank = { name: PLANS[plan].name, prefix: tag.prefix, color: tag.color, gradient: tag.gradient || null, priority: planPriority[plan] ?? DEFAULT_PLAN_PRIORITY[plan] };
  if (!rank) return planRank;
  return planRank.priority < (rank.priority ?? 100) ? planRank : rank;
}

export function buildSnapshot(rows, planPriority = {}) {
  const priority = { ...DEFAULT_PLAN_PRIORITY, ...planPriority };
  const ranks = {};
  for (const r of rows) {
    const own = r.rank_prefix ? { name: r.rank_name, prefix: r.rank_prefix, color: r.rank_color, gradient: r.rank_gradient || null, priority: r.rank_priority ?? 100 } : null;
    const shown = displayRank(own, r.plan, priority);
    const key = normalizeName(r.gamertag);
    if (!shown || !shown.prefix || !key) continue;
    const prefix = String(shown.prefix).replace(/[§{}\[\]\u0000-\u001f]/g, "").trim().slice(0, 16);   // the Network Server's own clean_prefix
    if (!prefix) continue;
    ranks[key] = { gamertag: r.gamertag, name: shown.name, prefix, color: /^[0-9a-v]$/.test(String(shown.color)) ? shown.color : "f", gradient: shown.gradient || null };
  }
  return ranks;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  const rowsFile = arg("--rows"), out = arg("--out");
  if (!rowsFile || !out) { console.error("usage: node export_ranks.mjs --rows rows.json [--plan-priority '{...}'] --out ranks.json"); process.exit(1); }
  const rows = JSON.parse(readFileSync(rowsFile, "utf8"));
  const ranks = buildSnapshot(Array.isArray(rows) ? rows : rows.data?.rows ?? [], JSON.parse(arg("--plan-priority") || "{}"));
  writeFileSync(out, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), ranks }, null, 2) + "\n");
  console.log(`${Object.keys(ranks).length} players with a rank tag -> ${out}`);
}
