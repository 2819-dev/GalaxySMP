// Real estate agents (Marketplace > Plots > Agents): a job where players sell and rent out other players' plots and
// apartments for a commission.
//   * A player becomes a licensed agent once (a license fee from their bank checking goes to the government, when
//     there is one). They set their commission (0.5% to 10%) and a short pitch.
//   * A plot owner hires an agent for one of their plots; the agent accepts or declines. While the deal is active the
//     agent can list the plot for sale or rent at a price, change the price, or take it off the market, from the website.
//   * When the plot sells (or is rented) in the Marketplace, the game server pays the agent their commission out of the
//     price and the owner gets the rest. A sale ends the deal; rentals keep it going.
//   * Either side can end the deal at any time. A deal also ends by itself if the plot gets a new owner.
// Plots live on the game server, so listing and paying go through it (plotplus.py); the deals live here.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { voiceStub } from "./voice.js";
import { me, linked, clean, dollars } from "./stocks.js";
import { playerAccounts, companyAccount, tell } from "./bank.js";
import { government } from "./banks.js";
import { govPayee } from "./government.js";

export const LICENSE_FEE = 100_000;            // $1,000, once, to the government
export const COMMISSION_MIN_BP = 50, COMMISSION_MAX_BP = 1000, COMMISSION_DEFAULT_BP = 300;
const MAX_ACTIVE_DEALS = 15;                   // per agent
const MAX_RENT_DAYS = 30;
const num = (v) => Number(v || 0);
const URL_PLOTS = "/community#marketplace/plots";
const pctText = (bp) => `${(bp / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

const shapeAgent = (a) => ({ xuid: a.xuid, name: a.name, commission: a.commission_bp / 100, commissionBp: a.commission_bp, bio: a.bio, active: a.active,
  sales: a.sales, earned: num(a.earned_cents), since: a.licensed_at, deals: num(a.deals) });
const shapeDeal = (d, xuid) => ({ id: Number(d.id), plotId: d.plot_id, plot: d.plot_label, owner: d.owner_name, agent: d.agent_name, commission: d.commission_bp / 100,
  status: d.status, note: d.note, sales: d.sales, earned: num(d.earned_cents), lastSale: d.last_sale_cents == null ? null : num(d.last_sale_cents), at: d.created_at,
  youAre: d.owner_xuid === xuid ? "owner" : d.agent_xuid === xuid ? "agent" : null });

async function liveMap(env) {
  return voiceStub(env).fetch("https://voice/internal/map").then((r) => r.json()).catch(() => ({ plots: [] }));
}
async function listings(env) {
  return voiceStub(env).fetch("https://voice/internal/plots").then((r) => r.json()).catch(() => ({ plots: [] }));
}
const plotName = (p) => p.label || (p.apt ? `Apartment #${p.id}` : p.kind === "shop" ? `Shop plot #${p.id}` : `Plot #${p.id}`);
async function ownedPlots(env, xuid) {
  const live = await liveMap(env);
  return (live.plots || []).filter((p) => p.owner_xuid === xuid && p.kind !== "area" && p.id != null).map((p) => ({ id: Number(p.id), label: plotName(p), apt: Boolean(p.apt), shop: p.kind === "shop" }));
}

// GET /api/realty: the agents, your agent profile, your deals (as owner or agent) and your plots
export async function realtyView(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const [agents, mine, deals, gov] = await Promise.all([
    sql`SELECT a.*, (SELECT count(*) FROM realty_deals d WHERE d.agent_xuid = a.xuid AND d.status = 'active') AS deals FROM realty_agents a WHERE a.active ORDER BY a.sales DESC, a.earned_cents DESC, a.licensed_at LIMIT 100`,
    who.xuid ? sql`SELECT a.*, 0 AS deals FROM realty_agents a WHERE a.xuid = ${who.xuid}` : [],
    who.xuid ? sql`SELECT * FROM realty_deals WHERE (owner_xuid = ${who.xuid} OR agent_xuid = ${who.xuid}) AND (status IN ('offered', 'active') OR created_at > now() - interval '30 days') ORDER BY (status IN ('offered', 'active')) DESC, id DESC LIMIT 40` : [],
    government(sql),
  ]);
  const plots = who.xuid ? await ownedPlots(env, who.xuid) : [];
  const listed = new Map(((await listings(env)).plots || []).map((p) => [Number(p.id), p]));
  return json({
    ok: true, linked: Boolean(who.xuid),
    agents: agents.map(shapeAgent),
    me: mine[0] ? shapeAgent(mine[0]) : null,
    deals: deals.map((d) => ({ ...shapeDeal(d, who.xuid), listing: listed.get(d.plot_id) ? { type: listed.get(d.plot_id).type, price: num(listed.get(d.plot_id).price), maxDays: listed.get(d.plot_id).maxDays } : null })),
    plots,
    licenseFee: gov ? LICENSE_FEE : 0, government: gov ? gov.name : null,
    commission: { min: COMMISSION_MIN_BP / 100, max: COMMISSION_MAX_BP / 100, default: COMMISSION_DEFAULT_BP / 100 },
  });
}

// POST /api/realty/agent { bio, commission (percent), active }: get your license, or change your profile
export async function saveAgent(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `realty:${who.user.id}`);
  const b = await readJson(request);
  const bp = Math.round(Number(b.commission ?? COMMISSION_DEFAULT_BP / 100) * 100);
  if (!(bp >= COMMISSION_MIN_BP && bp <= COMMISSION_MAX_BP)) throw new HttpError(400, `Choose a commission between ${pctText(COMMISSION_MIN_BP)} and ${pctText(COMMISSION_MAX_BP)}.`);
  const bio = b.bio ? await clean(sql, b.bio, 200, "Your pitch") : "";
  const [had] = await sql`SELECT xuid FROM realty_agents WHERE xuid = ${who.xuid}`;
  if (had) {
    await sql`UPDATE realty_agents SET commission_bp = ${bp}::int, bio = ${bio}::text, active = ${b.active !== false}::boolean, name = ${who.name}::text WHERE xuid = ${who.xuid}`;
    return json({ ok: true, message: b.active === false ? "You're off the agent list. Your active deals keep going until you or the owners end them." : "Your agent profile is saved. New deals use your new commission." });
  }
  // first time: the license fee, from checking to the government
  const gov = await government(sql);
  const { checking } = await playerAccounts(sql, who.xuid);
  if (gov) {
    const to = await govPayee(sql, "housing", gov);   // the housing agency, when there is one
    const govAcct = await companyAccount(sql, to.id, to.name);
    const [r] = await sql`
      WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${LICENSE_FEE}::bigint WHERE id = ${Number(checking.id)}::bigint AND balance_cents >= ${LICENSE_FEE}::bigint RETURNING id, balance_cents),
      t1 AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${-LICENSE_FEE}::bigint, balance_cents, 'agent license', 'Real estate agent license' FROM d RETURNING 1),
      g AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${LICENSE_FEE}::bigint WHERE id = ${Number(govAcct.id)}::bigint AND EXISTS (SELECT 1 FROM d) RETURNING id, balance_cents),
      t2 AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${LICENSE_FEE}::bigint, balance_cents, 'agent license', ${`Real estate license: ${who.name}`}::text FROM g RETURNING 1),
      a AS (INSERT INTO realty_agents (xuid, name, commission_bp, bio) SELECT ${who.xuid}::text, ${who.name}::text, ${bp}::int, ${bio}::text FROM d ON CONFLICT (xuid) DO NOTHING RETURNING 1)
      SELECT (SELECT count(*) FROM d)::int AS paid`;
    if (!r?.paid) throw new HttpError(409, `The agent license costs ${dollars(LICENSE_FEE)}, paid once from your bank checking. You have ${dollars(num(checking.balance_cents))} there.`);
  } else {
    await sql`INSERT INTO realty_agents (xuid, name, commission_bp, bio) VALUES (${who.xuid}::text, ${who.name}::text, ${bp}::int, ${bio}::text) ON CONFLICT (xuid) DO NOTHING`;
  }
  return json({ ok: true, message: `You're a licensed real estate agent${gov ? ` (${dollars(LICENSE_FEE)} license paid to ${gov.name})` : ""}. Plot owners can now hire you.` });
}

// POST /api/realty/deals { agent (xuid), plot (id), note }: a plot owner asks an agent to sell or rent out their plot
export async function hireAgent(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `realty:${who.user.id}`);
  const b = await readJson(request);
  const [a] = await sql`SELECT * FROM realty_agents WHERE xuid = ${String(b.agent || "")} AND active`;
  if (!a) throw new HttpError(404, "That agent isn't taking clients right now.");
  if (a.xuid === who.xuid) throw new HttpError(400, "You can't be your own agent. You can list your plot yourself in the Plot Manager.");
  const plot = (await ownedPlots(env, who.xuid)).find((p) => p.id === Math.floor(Number(b.plot)));
  if (!plot) throw new HttpError(404, "Choose one of your own plots. (If you just claimed it, wait a minute for the map to catch up.)");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM realty_deals WHERE agent_xuid = ${a.xuid} AND status IN ('offered', 'active')`;
  if (n >= MAX_ACTIVE_DEALS) throw new HttpError(409, `${a.name} has ${MAX_ACTIVE_DEALS} plots already. Choose another agent.`);
  const note = b.note ? await clean(sql, b.note, 200, "Your note") : "";
  const [d] = await sql`INSERT INTO realty_deals (plot_id, plot_label, owner_xuid, owner_name, agent_xuid, agent_name, commission_bp, note)
                        VALUES (${plot.id}::int, ${plot.label}::text, ${who.xuid}::text, ${who.name}::text, ${a.xuid}::text, ${a.name}::text, ${a.commission_bp}::int, ${note}::text)
                        ON CONFLICT DO NOTHING RETURNING id`;
  if (!d) throw new HttpError(409, "This plot already has an agent (or an offer waiting). End that one first.");
  await tell(env, sql, a.xuid, "New client", `${who.name} wants you to sell or rent out ${plot.label} for ${pctText(a.commission_bp)}. Accept or decline in Marketplace > Plots > Agents.`, `realty-${d.id}`, URL_PLOTS);
  return json({ ok: true, message: `Sent to ${a.name}. When they accept, they can list ${plot.label} for you. Their commission is ${pctText(a.commission_bp)} of the price.` });
}

async function askPlugin(env, msg) {
  return voiceStub(env).fetch("https://voice/internal/ask", { method: "POST", body: JSON.stringify({ type: "plots_market", ...msg }) })
    .then((r) => r.json()).catch(() => ({ ok: false, message: "The server is offline right now." }));
}

// POST /api/realty/deals/:id { action: accept | decline | end | list | unlist, kind ("sell" | "rent"), price (cents), days }
export async function dealAction(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `realty:${who.user.id}`);
  const b = await readJson(request);
  const [d] = await sql`SELECT * FROM realty_deals WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND (owner_xuid = ${who.xuid} OR agent_xuid = ${who.xuid})`;
  if (!d) throw new HttpError(404, "That deal isn't yours.");
  const isAgent = d.agent_xuid === who.xuid, isOwner = d.owner_xuid === who.xuid;
  const other = isAgent ? d.owner_xuid : d.agent_xuid;
  const id = Number(d.id);
  if (b.action === "accept" || b.action === "decline") {
    if (!isAgent) throw new HttpError(403, "Only the agent can answer.");
    const accept = b.action === "accept";
    const [ok] = await sql`UPDATE realty_deals SET status = ${accept ? "active" : "declined"}::text, decided_at = now() WHERE id = ${id} AND status = 'offered' RETURNING id`;
    if (!ok) throw new HttpError(409, "That offer was already answered or withdrawn.");
    await tell(env, sql, d.owner_xuid, accept ? "Agent hired" : "Agent declined", accept ? `${d.agent_name} is now your agent for ${d.plot_label}. They'll list it for you.` : `${d.agent_name} can't take ${d.plot_label}. Try another agent.`, `realty-${id}`, URL_PLOTS);
    return json({ ok: true, message: accept ? `You're the agent for ${d.plot_label}. List it for sale or rent when you're ready.` : "Declined." });
  }
  if (b.action === "end") {
    const [ok] = await sql`UPDATE realty_deals SET status = 'ended', ended_at = now() WHERE id = ${id} AND status IN ('offered', 'active') RETURNING id`;
    if (!ok) throw new HttpError(409, "That deal already ended.");
    await tell(env, sql, other, "Agent deal ended", `${who.name} ended the deal for ${d.plot_label}.${isOwner ? "" : " Your plot stays listed at the same price; change it in the Plot Manager."}`, `realty-${id}`, URL_PLOTS);
    return json({ ok: true, message: isAgent ? "You're no longer the agent for this plot." : "The deal ended. The plot stays listed at its price; change or stop the listing in the Plot Manager." });
  }
  if (b.action === "list" || b.action === "unlist") {
    if (d.status !== "active") throw new HttpError(409, "The agent has to accept the deal first.");
    if (b.action === "unlist") {
      const a = await askPlugin(env, { op: "unlist", id: d.plot_id, owner: d.owner_xuid });
      if (!a.ok) throw new HttpError(409, a.message || "The server couldn't take it off the market.");
      return json({ ok: true, message: `${d.plot_label} is off the market.` });
    }
    const kind = b.kind === "rent" ? "rent" : "sell";
    const price = Math.round(Number(b.price));
    if (!(price >= 100 && price <= 10_000_000_000)) throw new HttpError(400, "Choose a price of at least $1.");
    const days = Math.max(1, Math.min(MAX_RENT_DAYS, Math.round(Number(b.days) || 7)));
    const a = await askPlugin(env, { op: "list", id: d.plot_id, owner: d.owner_xuid, kind, price, days, by: who.name });
    if (!a.ok) {
      if (a.gone) await sql`UPDATE realty_deals SET status = 'ended', ended_at = now() WHERE id = ${id} AND status = 'active'`;
      throw new HttpError(409, a.message || "The server couldn't list it.");
    }
    if (isAgent) await tell(env, sql, d.owner_xuid, "Your plot is listed", `${d.agent_name} listed ${d.plot_label} ${kind === "sell" ? `for sale at ${dollars(price)}` : `for rent at ${dollars(price)} a day`}.`, `realty-${id}`, URL_PLOTS);
    return json({ ok: true, message: `${d.plot_label} is ${kind === "sell" ? `for sale at ${dollars(price)}` : `for rent at ${dollars(price)} a day (up to ${days} days)`} in the Marketplace.` });
  }
  throw new HttpError(400, "Unknown action.");
}

// The active deal for a plot (used when someone buys or rents it in the Marketplace): what the game server needs to pay the agent.
export async function agentFor(sql, plotId) {
  const [d] = await sql`SELECT id, owner_xuid, agent_xuid, agent_name, commission_bp FROM realty_deals WHERE plot_id = ${Math.floor(Number(plotId) || 0)}::int AND status = 'active'`;
  return d ? { deal: Number(d.id), xuid: d.agent_xuid, name: d.agent_name, bp: d.commission_bp, owner: d.owner_xuid } : null;
}
// After a Marketplace purchase: the game server says how much commission it paid. A sale ends the deal.
export async function recordSale(env, sql, agent, { op, price, commission, buyer }) {
  if (!agent) return;
  const paid = Math.max(0, Math.round(Number(commission) || 0));
  if (op === "buy") {
    await sql`UPDATE realty_deals SET status = 'sold', ended_at = now(), sales = sales + 1, earned_cents = earned_cents + ${paid}::bigint, last_sale_cents = ${Math.round(Number(price) || 0)}::bigint WHERE id = ${agent.deal}`;
  } else {
    await sql`UPDATE realty_deals SET sales = sales + 1, earned_cents = earned_cents + ${paid}::bigint, last_sale_cents = ${Math.round(Number(price) || 0)}::bigint WHERE id = ${agent.deal}`;
  }
  if (paid) {
    await sql`UPDATE realty_agents SET sales = sales + 1, earned_cents = earned_cents + ${paid}::bigint WHERE xuid = ${agent.xuid}`;
    await tell(env, sql, agent.xuid, op === "buy" ? "You sold a plot" : "You rented out a plot", `${buyer} ${op === "buy" ? "bought" : "rented"} a plot you're the agent for. Your commission of ${dollars(paid)} was added to your balance in game.`, `realty-${agent.deal}`, URL_PLOTS);
  }
}
// Marketplace > Plots: the agent of each listed plot, by plot id
export async function agentsByPlot(sql, ids) {
  if (!ids.length) return new Map();
  const rows = await sql`SELECT plot_id, agent_name, commission_bp FROM realty_deals WHERE status = 'active' AND plot_id = ANY(${ids}::int[])`;
  return new Map(rows.map((r) => [r.plot_id, r.agent_name]));
}

// Every 5 minutes: deals whose plot has a new owner end by themselves.
export async function cron(env) {
  const sql = getDb(env);
  const live = await liveMap(env);
  if (!live?.statusAt || Date.now() - live.statusAt > 864e5 || !(live.plots || []).length) return;   // only from a fresh plot list
  const owner = new Map((live.plots || []).map((p) => [Number(p.id), p.owner_xuid || null]));
  const open = await sql`SELECT id, plot_id, owner_xuid, agent_xuid, plot_label FROM realty_deals WHERE status IN ('offered', 'active') LIMIT 200`;
  for (const d of open) {
    if (!owner.has(d.plot_id) || owner.get(d.plot_id) === d.owner_xuid) continue;
    const [ok] = await sql`UPDATE realty_deals SET status = 'ended', ended_at = now() WHERE id = ${Number(d.id)} AND status IN ('offered', 'active') RETURNING id`;
    if (ok) await tell(env, sql, d.agent_xuid, "Agent deal ended", `${d.plot_label} has a new owner, so your deal for it ended.`, `realty-${d.id}`, URL_PLOTS);
  }
}

export const routes = [
  ["GET", "/api/realty", realtyView],
  ["POST", "/api/realty/agent", saveAgent],
  ["POST", "/api/realty/deals", hireAgent],
  ["POST", "/api/realty/deals/:id", dealAction],
];
