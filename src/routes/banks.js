// Banks, card networks and the government; the cards players carry; ATMs and bank branches; standing orders.
//   * Institutions are companies with `institution` set ('bank', 'network' or 'government'). Only the server owner can
//     found one (none come ready-made: the owner names them), and its Founder (or the owner) can hand it to another
//     player. They're private companies that aren't traded on the stock market. Their money is their company account.
//   * A bank: players move their checking and savings to it. It lends to its customers FROM ITS OWN ACCOUNT and every
//     repayment goes back into it; it pays its customers' savings interest from its account too. It designs card types
//     (debit, credit, prepaid, business) with a name, colour, network, weekly fee, cashback and credit limit, and sets
//     a fee for other banks' customers at its ATMs. Customers of no bank stay with Galaxy Bank, the server's basic bank
//     (loans and savings interest from the server, the original Galaxy Card).
//   * A card network: banks put their cards on one. It earns up to 1% of every purchase, paid by the card's bank.
//   * The government is a company like these, but it's started and run in the Government app (government.js, govmanage.js).
//   * Cards: a player can carry several. Each type pays from a different place (bank-math.js CARD_KINDS); anything a
//     card can't cover when a charge arrives (a purchase the game approved a moment before) is owed on the card and
//     billed with its weekly statement.
//   * ATMs and branches are blocks in game (GalaxyLink bank.py). The plugin sends us where they are. Once there's at
//     least one, cash goes in and out of the bank only at an ATM or a branch (Control Panel switch).
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { isOwner } from "../lib/names.js";
import { cardStyle, styleColor, mergeGroups, DESIGN_GROUPS, BACK_NOTE_MAX } from "../../public/js/card-designs.js";
import { me, linked, clean, dollars } from "./stocks.js";
import {
  settings, playerAccounts, companyAccount, credit, transfer, tell, scoreOf, addEvent, runsCompany, amountOf, num, MAX_AMOUNT, assertBanked, companyBank,
} from "./bank.js";
import {
  TICKER_RE, TOTAL_SHARES, FOUNDER_SHARES, POOL_START,
} from "../../public/js/stock-math.js";
import {
  INSTITUTIONS, ATM_FEE_MAX, NETWORK_FEE_MAX_BP, LOAN_RATE_PCT, SAVINGS_BP_MAX, PRODUCT_FEE_MAX, CASHBACK_MAX_BP, LIMIT_PCT, MAX_CARDS,
  MAX_PRODUCTS, CARD_KINDS, cardSpend, hasCredit, CHARGE_LATE_BP, CHARGE_LATE_MIN, PRODUCT_KINDS, DAILY_LIMIT_MAX, CARD_STATEMENT_DAYS, CARD_GRACE_DAYS, CARD_INTEREST_BP, CARD_LATE_FEE, cardMinimum,
  STANDING_DAYS, MAX_STANDING, STANDING_FAILS,
} from "../../public/js/bank-math.js";

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const siteOwner = (env, user) => Boolean(user) && isOwner(env, user.username, user.platform === "bedrock");
const intIn = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
const last4 = () => String(Math.floor(Math.random() * 10_000)).padStart(4, "0");

// ---------- institutions ----------
const INST_DEFAULTS = {
  bank: { color: "#2457eb", slogan: "", atmFee: 0, loanRatePct: 100, savingsBp: 50, lendingOn: true, cardsOn: true, reserve: 0, maxLoan: 0 },
  network: { color: "#2457eb", slogan: "", feeBp: 0 },
  government: { color: "#2457eb", slogan: "" },
  agency: { slogan: "" },   // a government agency (government.js)
};
export const instSettings = (c) => ({ ...INST_DEFAULTS[c.institution], ...(c.inst_settings && typeof c.inst_settings === "object" ? c.inst_settings : {}) });

// The bank that holds a player's accounts (null: Galaxy Bank, the server's own).
export async function bankOf(sql, xuid) {
  const [r] = await sql`SELECT c.* FROM bank_accounts a JOIN companies c ON c.id = a.bank_id AND c.status = 'active' AND c.institution = 'bank'
                         WHERE a.xuid = ${xuid} AND a.kind = 'checking'`;
  if (r) return { ...r, id: Number(r.id), settings: instSettings(r) };
  return primaryBank(sql);   // accounts with no bank of their own are at the server's main bank
}
// The server's main bank (Control Panel / #Bank > Banks: the owner picks it). New accounts open there.
export async function primaryBank(sql) {
  const cfg = await settings(sql);
  if (!cfg.primaryBank) return null;
  const [c] = await sql`SELECT * FROM companies WHERE id = ${Number(cfg.primaryBank)}::bigint AND status = 'active' AND institution = 'bank'`;
  return c ? { ...c, id: Number(c.id), settings: instSettings(c) } : null;
}
export async function government(sql) {
  const [g] = await sql`SELECT * FROM companies WHERE institution = 'government' AND status = 'active' ORDER BY id LIMIT 1`;
  return g ? { ...g, id: Number(g.id) } : null;
}
async function activeInst(sql, id, type = null) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${Math.floor(Number(id) || 0)}::bigint AND status = 'active' AND institution IN ('bank', 'network')`;
  if (!c || (type && c.institution !== type)) throw new HttpError(404, type === "network" ? "That card network isn't open." : type === "bank" ? "That bank isn't open." : "Not found.");
  return { ...c, id: Number(c.id), settings: instSettings(c) };
}
const shapeProduct = (p) => ({
  id: Number(p.id), bankId: Number(p.bank_id), name: p.name, kind: p.kind, kindName: CARD_KINDS[p.kind]?.name || p.kind, color: p.color,
  weeklyFee: num(p.weekly_fee_cents), cashbackBp: p.cashback_bp, limitPct: p.limit_pct, minScore: p.min_score, active: p.active, inviteOnly: Boolean(p.invite_only), perks: p.perks || "", design: cardStyle(p.design),
  network: p.network_id ? { id: Number(p.network_id), name: p.network_name || "" } : null,
});

// GET /api/bank/institutions: every bank and card network (the government is in the Government app, govmanage.js), with the cards each bank offers.
export async function listInstitutions(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const [rows, products, places, customers, mine, invites, cfg] = await Promise.all([
    sql`SELECT c.*, (SELECT count(*) FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${who.xuid || ""}::text AND m.role = 'cofounder')::int AS cof
          FROM companies c WHERE c.institution IN ('bank', 'network') AND c.status = 'active' ORDER BY c.institution, c.name`,
    sql`SELECT p.*, n.name AS network_name FROM bank_card_products p LEFT JOIN companies n ON n.id = p.network_id WHERE p.deleted_at IS NULL ORDER BY p.bank_id, p.kind, p.weekly_fee_cents, p.id`,
    sql`SELECT bank_id, kind, count(*)::int AS n FROM bank_places WHERE bank_id IS NOT NULL GROUP BY bank_id, kind`,
    sql`SELECT bank_id, count(*)::int AS n FROM bank_accounts WHERE kind = 'checking' AND bank_id IS NOT NULL GROUP BY bank_id`,
    who.xuid ? bankOf(sql, who.xuid) : null,
    sql`SELECT i.*, (i.xuid = ${who.xuid || ""}::text) AS me FROM bank_card_invites i ORDER BY i.id DESC LIMIT 500`,
    settings(sql),
  ]);
  const asked = who.xuid ? await sql`SELECT product_id, status, decided_at FROM bank_card_requests WHERE xuid = ${who.xuid}` : [];
  const owner = siteOwner(env, who.user);
  const out = { banks: [], networks: [] };
  for (const c of rows) {
    const id = Number(c.id), s = instSettings(c);
    const runs = Boolean(who.xuid) && (c.owner_xuid === who.xuid || c.cof > 0);
    const base = { id, name: c.name, ticker: c.ticker, description: c.description, owner: c.owner_name, color: s.color, slogan: s.slogan, runs, founder: Boolean(who.xuid) && c.owner_xuid === who.xuid };
    if (c.institution === "bank") {
      out.banks.push({
        ...base, atmFee: s.atmFee, loanRatePct: s.loanRatePct, savingsBp: s.savingsBp, lendingOn: s.lendingOn !== false, cardsOn: s.cardsOn !== false,
        customers: customers.find((x) => Number(x.bank_id) === id)?.n || 0,
        atms: places.find((x) => Number(x.bank_id) === id && x.kind === "atm")?.n || 0,
        branches: places.find((x) => Number(x.bank_id) === id && x.kind === "branch")?.n || 0,
        primary: Number(cfg.primaryBank) === id,
        products: products.filter((p) => Number(p.bank_id) === id && (p.active || runs || owner))
          .map((p) => ({ ...shapeProduct(p), invited: invites.some((i) => i.me && !i.used_at && Number(i.product_id) === Number(p.id)),
            requested: p.invite_only ? asked.find((a) => Number(a.product_id) === Number(p.id))?.status || null : undefined,
            invites: runs || owner ? invites.filter((i) => Number(i.product_id) === Number(p.id)).map((i) => ({ name: i.name, used: Boolean(i.used_at) })) : undefined })),
      });
    } else out.networks.push({ ...base, feeBp: s.feeBp });
  }
  return json({
    ok: true, owner, myBank: mine ? mine.id : null, primaryBank: cfg.primaryBank ? Number(cfg.primaryBank) : null, ...out,
    rules: { atmFeeMax: ATM_FEE_MAX, networkFeeMaxBp: NETWORK_FEE_MAX_BP, loanRatePct: LOAN_RATE_PCT, savingsBpMax: SAVINGS_BP_MAX, feeMax: PRODUCT_FEE_MAX, cashbackMaxBp: CASHBACK_MAX_BP, limitPct: LIMIT_PCT, maxProducts: MAX_PRODUCTS, kinds: CARD_KINDS, types: INSTITUTIONS },
  });
}

// POST /api/bank/institutions { type, name, ticker, description, color }: the server owner founds a bank or card network.
export async function foundInstitution(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (!siteOwner(env, who.user)) throw new HttpError(403, "Only the server owner can found banks and card networks.");
  await rateLimit(env, "POLL_LIMITER", `instfound:${who.user.id}`);
  const body = await readJson(request);
  const type = String(body.type || "");
  if (type === "government") throw new HttpError(400, "The government starts in the Government app: gov.galaxymc.us.");
  if (!["bank", "network"].includes(type)) throw new HttpError(400, "Pick a bank or a card network.");
  const c = await createInstitution(sql, who, type, body);
  const what = { bank: "Your bank is open. Design its cards and put money in its account so it can lend.", network: "Your card network is open. Banks can now put their cards on it." }[type];
  return json({ ok: true, id: c.id, message: `${c.name} is founded. ${what}` });
}
// The letters for a government or agency (they go on its papers, like DMV-00012). It has no ticker anyone types or trades:
// the usual one, else the first letters of its name, else the next free one.
export async function codeFor(sql, name, usual = "") {
  const words = String(name).toUpperCase().replace(/[^A-Z ]/g, "").split(/\s+/).filter((w) => w && !["OF", "THE", "AND", "FOR"].includes(w));
  const all = words.join(""), first = words.map((w) => w[0]).join(""), base = (first.length >= 3 ? first : all || "GOV").slice(0, 5).padEnd(3, "X");
  const tries = [String(usual || "").toUpperCase(), base, all.slice(0, 4), all.slice(0, 5), ...[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((l) => base.slice(0, 4) + l)].filter((t) => TICKER_RE.test(t));
  for (let i = 0; i < 40; i++) tries.push(Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => "BCDFGHJKLMNPQRSTVWXZ"[n % 20]).join(""));
  const used = new Set((await sql`SELECT ticker FROM companies WHERE ticker = ANY(${tries}::text[])`).map((r) => r.ticker));
  for (const t of tries) if (!used.has(t) && (await clean(sql, t, 5, "Name").then(() => true, () => false))) return t;
  throw new HttpError(409, "Try another name.");
}
// Makes the company behind a bank, a card network or the government (govmanage.js), with its account.
export async function createInstitution(sql, who, type, body) {
  const name = await clean(sql, body.name, 28, "Name");
  if (name.length < 3) throw new HttpError(400, "The name needs at least 3 characters.");
  const gov = type === "government";
  const ticker = gov ? await codeFor(sql, name, "GOV") : String(body.ticker || "").toUpperCase();
  if (!TICKER_RE.test(ticker)) throw new HttpError(400, "The short code is 3 to 5 capital letters, like GLXB.");
  const description = body.description ? await clean(sql, body.description, 200, "Description") : "";
  const color = COLOR_RE.test(String(body.color || "")) ? String(body.color) : INST_DEFAULTS[type].color;
  const [dupe] = await sql`SELECT 1 AS x FROM companies WHERE ticker = ${ticker} OR lower(name) = lower(${name}) LIMIT 1`;
  if (dupe) throw new HttpError(409, "A company already uses that name or code.");
  const [c] = await sql`
    WITH c AS (
      INSERT INTO companies (owner_xuid, owner_user_id, owner_name, name, ticker, kind, description, shares_total, pool_shares, reserve_cents, industry, visibility, filing_cents, institution, inst_settings)
      VALUES (${who.xuid}::text, ${who.user.id}::bigint, ${who.name}::text, ${name}::text, ${ticker}::text, 'company', ${description}::text, ${TOTAL_SHARES}::int, ${POOL_START}::int, 0, 'finance', 'private', 0, ${type}::text, ${JSON.stringify({ color })}::jsonb)
      ON CONFLICT DO NOTHING RETURNING id),
    h AS (INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT id, ${who.xuid}::text, ${who.name}::text, ${FOUNDER_SHARES}::int, 0 FROM c WHERE NOT ${gov}::boolean RETURNING 1)   -- (nobody owns shares of a government)
    SELECT id FROM c`;
  if (!c) throw new HttpError(409, "A company already uses that name or code.");
  await companyAccount(sql, Number(c.id), name);
  {
    const { postTimeline } = await import("./feed.js");
    const label = { bank: "opened a bank", network: "started a card network", government: "set up the government" }[type] || "started a company";
    await postTimeline(sql, { kind: "business", xuid: who.xuid, name: who.name, title: `${label}: ${name}`, detail: description || "", icon: "bank", dedupe: `biz:${c.id}` });
  }
  return { id: Number(c.id), name };
}

// Who may manage an institution: its Founder or a Co-Founder, and the server owner. Some things are Founder-only.
async function managed(request, env, id, founderOnly = false) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `inst:${who.user.id}`);
  const c = await activeInst(sql, id);
  if (!siteOwner(env, who.user)) await runsCompany(sql, who, c.id, founderOnly);
  return { sql, who, c };
}

// GET /api/bank/institutions/:id/manage: the management view for a bank or card network (the Galaxy Bank app)
export async function instManage(request, env, ctx, url, params) {
  const { sql, c } = await managed(request, env, params.id);
  const acct = await companyAccount(sql, c.id, c.name);
  const id = c.id;
  const [tx, [dep], [cards], loans, customers, places, products, [net], [inflow]] = await Promise.all([
    sql`SELECT * FROM bank_tx WHERE account_id = ${Number(acct.id)}::bigint ORDER BY id DESC LIMIT 40`,
    sql`SELECT COALESCE(sum(balance_cents), 0)::bigint AS held, count(DISTINCT COALESCE(xuid, 'co' || company_id::text))::int AS customers,
               count(*) FILTER (WHERE kind = 'company')::int AS businesses FROM bank_accounts WHERE bank_id = ${id}`,
    sql`SELECT count(*)::int AS n, COALESCE(sum(owed_cents), 0)::bigint AS owed, COALESCE(sum(limit_cents), 0)::bigint AS lim FROM bank_cards WHERE bank_id = ${id} AND closed_at IS NULL`,
    sql`SELECT id, name, kind, principal_cents, total_cents, fees_cents, paid_cents, status, created_at, closed_at, term_days, rate_bp, missed FROM bank_loans WHERE bank_id = ${id}
         ORDER BY (status = 'paid'), id DESC LIMIT 100`,
    sql`SELECT a.xuid, p.gamertag AS name, min(a.created_at) AS since, sum(a.balance_cents)::bigint AS held,
               sum(a.balance_cents) FILTER (WHERE a.kind = 'savings')::bigint AS savings,
               (SELECT count(*)::int FROM bank_cards k WHERE k.xuid = a.xuid AND k.bank_id = ${id} AND k.closed_at IS NULL) AS cards,
               (SELECT COALESCE(sum(GREATEST(0, l.total_cents + l.fees_cents - l.paid_cents)), 0)::bigint FROM bank_loans l WHERE l.xuid = a.xuid AND l.bank_id = ${id} AND l.status <> 'paid') AS owes
          FROM bank_accounts a LEFT JOIN players p ON p.xuid = a.xuid
         WHERE a.bank_id = ${id} AND a.xuid IS NOT NULL GROUP BY a.xuid, p.gamertag ORDER BY sum(a.balance_cents) DESC LIMIT 200`,
    sql`SELECT key, kind, dim, x, y, z, updated_at FROM bank_places WHERE bank_id = ${id} ORDER BY kind, updated_at DESC`,
    sql`SELECT p.id, p.name, (SELECT count(*)::int FROM bank_cards k WHERE k.product_id = p.id AND k.closed_at IS NULL) AS out FROM bank_card_products p WHERE p.bank_id = ${id} AND p.deleted_at IS NULL ORDER BY p.id`,
    sql`SELECT count(*)::int AS n, COALESCE(sum(cents), 0)::bigint AS volume FROM bank_card_tx t JOIN bank_cards k ON k.id = t.card_id WHERE k.network_id = ${id} AND t.kind = 'charge' AND t.created_at > now() - interval '30 days'`,
    sql`SELECT COALESCE(sum(cents) FILTER (WHERE cents > 0), 0)::bigint AS inc, COALESCE(-sum(cents) FILTER (WHERE cents < 0), 0)::bigint AS out FROM bank_tx WHERE account_id = ${Number(acct.id)}::bigint AND created_at > now() - interval '30 days'`,
  ]);
  const reqs = c.institution === "bank" ? await sql`SELECT r.id, r.product_id, p.name AS product, r.name, r.note, r.status, r.created_at, r.decided_at, r.decided_by FROM bank_card_requests r
      JOIN bank_card_products p ON p.id = r.product_id WHERE p.bank_id = ${id} AND (r.status = 'pending' OR r.decided_at > now() - interval '14 days') ORDER BY (r.status = 'pending') DESC, r.id DESC LIMIT 100` : [];
  const msgs = reqs.length ? await sql`SELECT request_id, from_bank, body, created_at FROM bank_card_request_msgs WHERE request_id = ANY(${reqs.map((r) => Number(r.id))}::bigint[]) ORDER BY id` : [];
  const open = loans.filter((l) => l.status !== "paid");
  const lent = open.reduce((a, l) => a + Math.max(0, num(l.total_cents) + num(l.fees_cents) - num(l.paid_cents)), 0);
  const s = instSettings(c);
  // extra numbers for each kind: a bank's savings cost and business customers, a network's banks
  let extra = {};
  if (c.institution === "bank") {
    const [[sv], biz] = await Promise.all([
      sql`SELECT COALESCE(sum(balance_cents), 0)::bigint AS savings FROM bank_accounts WHERE bank_id = ${id} AND kind = 'savings'`,
      sql`SELECT co.id, co.name, co.ticker, a.balance_cents FROM bank_accounts a JOIN companies co ON co.id = a.company_id WHERE a.bank_id = ${id} AND a.kind = 'company' ORDER BY a.balance_cents DESC LIMIT 100`,
    ]);
    extra = { savings: num(sv?.savings), weeklyInterest: Math.round((num(sv?.savings) * (s.savingsBp || 0)) / 10_000),
      businesses: biz.map((b) => ({ id: Number(b.id), name: b.name, ticker: b.ticker, balance: num(b.balance_cents) })) };
  } else if (c.institution === "network") {
    const banks = await sql`SELECT b.id, b.name, count(DISTINCT p.id)::int AS types, count(k.id)::int AS cards FROM bank_card_products p JOIN companies b ON b.id = p.bank_id
                             LEFT JOIN bank_cards k ON k.product_id = p.id AND k.closed_at IS NULL WHERE p.network_id = ${id} GROUP BY b.id, b.name ORDER BY count(k.id) DESC`;
    extra = { banks: banks.map((b) => ({ id: Number(b.id), name: b.name, types: b.types, cards: b.cards })) };
  }
  return json({
    ok: true, id, name: c.name, ticker: c.ticker, type: c.institution, owner: c.owner_name, settings: s, ...extra,
    account: { id: Number(acct.id), number: acct.number, balance: num(acct.balance_cents) },
    month: { income: num(inflow?.inc), spent: num(inflow?.out) },
    stats: { held: num(dep?.held), customers: dep?.customers || 0, businesses: dep?.businesses || 0, cards: cards?.n || 0, cardOwed: num(cards?.owed), cardLimits: num(cards?.lim), lent, loanCount: open.length,
      defaulted: open.filter((l) => l.status === "defaulted").length,
      atms: places.filter((p) => p.kind === "atm").length, branches: places.filter((p) => p.kind === "branch").length, networkCharges: net?.n || 0, networkVolume: num(net?.volume) },
    requests: reqs.map((r) => ({ id: Number(r.id), product: r.product, productId: Number(r.product_id), name: r.name, status: r.status, at: r.created_at, decidedAt: r.decided_at,
      messages: msgs.filter((x) => Number(x.request_id) === Number(r.id)).map((x) => ({ fromBank: x.from_bank, from: x.from_bank ? c.name : r.name, body: x.body, at: x.created_at })) })),
    places: places.map((p) => ({ key: p.key, kind: p.kind, dim: p.dim, x: p.x, y: p.y, z: p.z, at: p.updated_at })),
    products: products.map((p) => ({ id: Number(p.id), name: p.name, out: p.out })),
    loans: loans.map((l) => ({ id: Number(l.id), name: l.name, kind: l.kind, plotLabel: l.plot_label || null, principal: num(l.principal_cents), total: num(l.total_cents) + num(l.fees_cents), paid: num(l.paid_cents),
      owed: l.status === "paid" ? 0 : Math.max(0, num(l.total_cents) + num(l.fees_cents) - num(l.paid_cents)), status: l.status, rateBp: l.rate_bp, missed: l.missed, at: l.created_at,
      endsAt: new Date(new Date(l.created_at).getTime() + l.term_days * 86_400_000).toISOString(), closedAt: l.closed_at })),
    customers: customers.map((x) => ({ name: x.name || "Player", since: x.since, held: num(x.held), savings: num(x.savings), cards: x.cards || 0, owes: num(x.owes) })),
    activity: tx.map((t) => ({ id: Number(t.id), kind: t.kind, cents: num(t.cents), memo: t.memo, at: t.created_at })),
  });
}

// GET /api/bank/institutions/overview: every bank and network you run (the owner: all), with its money. The Manage page's list.
export async function instOverview(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const owner = siteOwner(env, who.user);
  const rows = await sql`SELECT c.id, c.name, c.ticker, c.institution, c.inst_settings, c.owner_name,
                                (SELECT balance_cents FROM bank_accounts a WHERE a.kind = 'company' AND a.company_id = c.id LIMIT 1) AS balance,
                                (SELECT COALESCE(sum(balance_cents), 0) FROM bank_accounts a WHERE a.bank_id = c.id) AS held,
                                (SELECT count(DISTINCT COALESCE(a.xuid, 'co' || a.company_id::text)) FROM bank_accounts a WHERE a.bank_id = c.id)::int AS customers,
                                (SELECT COALESCE(sum(GREATEST(0, l.total_cents + l.fees_cents - l.paid_cents)), 0) FROM bank_loans l WHERE l.bank_id = c.id AND l.status <> 'paid') AS lent
                           FROM companies c WHERE c.institution IN ('bank', 'network') AND c.status = 'active'
                            AND (${owner}::boolean OR c.owner_xuid = ${who.xuid} OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${who.xuid} AND m.role = 'cofounder'))
                          ORDER BY c.institution, c.name`;
  const [cfg] = await sql`SELECT value FROM economy_config WHERE key = 'bank'`;
  const primary = Number(cfg?.value?.primaryBank) || null;
  return json({ ok: true, owner, list: rows.map((r) => { const st = instSettings(r); return { id: Number(r.id), name: r.name, ticker: r.ticker, type: r.institution, color: st.color, owner: r.owner_name, primary: Number(r.id) === primary,
    balance: num(r.balance), held: num(r.held), customers: r.customers || 0, lent: num(r.lent), lendingOn: st.lendingOn !== false, cardsOn: st.cardsOn !== false }; }) });
}

// POST /api/bank/institutions/:id/settings { color, slogan, atmFee, loanRatePct, savingsBp, feeBp }
export async function instSettingsSave(request, env, ctx, url, params) {
  const { sql, c } = await managed(request, env, params.id);
  const b = await readJson(request);
  const cur = c.settings;
  const next = { color: COLOR_RE.test(String(b.color || "")) ? String(b.color) : cur.color, slogan: b.slogan === undefined ? cur.slogan : await clean(sql, String(b.slogan || ""), 60, "Slogan").catch(() => cur.slogan) };
  if (c.institution === "bank") {
    next.atmFee = intIn(b.atmFee, 0, ATM_FEE_MAX, cur.atmFee);
    next.loanRatePct = intIn(b.loanRatePct, LOAN_RATE_PCT[0], LOAN_RATE_PCT[1], cur.loanRatePct);
    next.savingsBp = intIn(b.savingsBp, 0, SAVINGS_BP_MAX, cur.savingsBp);
    next.lendingOn = b.lendingOn === undefined ? cur.lendingOn !== false : Boolean(b.lendingOn);
    next.cardsOn = b.cardsOn === undefined ? cur.cardsOn !== false : Boolean(b.cardsOn);
    next.reserve = intIn(b.reserve, 0, 1_000_000_000_00, cur.reserve || 0);
    next.maxLoan = intIn(b.maxLoan, 0, 1_000_000_000_00, cur.maxLoan || 0);
  } else if (c.institution === "network") next.feeBp = intIn(b.feeBp, 0, NETWORK_FEE_MAX_BP, cur.feeBp);
  await sql`UPDATE companies SET inst_settings = ${JSON.stringify(next)}::jsonb WHERE id = ${c.id}`;
  return json({ ok: true, settings: next, message: `${c.name} settings saved.` });
}

// POST /api/bank/institutions/:id/transfer { to: gamertag }: hands the whole institution to another player (Founder or server owner).
export async function instTransfer(request, env, ctx, url, params) {
  const { sql, who, c } = await managed(request, env, params.id, true);
  const message = await handOver(env, sql, who, c, (await readJson(request)).to);
  return json({ ok: true, message });
}
// Gives the company to another player, shares and all. The government's agencies go with it.
export async function handOver(env, sql, who, c, to) {
  const target = String(to || "").trim().replace(/^@/, "");
  const [p] = await sql`SELECT p.xuid, p.gamertag, u.id AS user_id FROM players p LEFT JOIN users u ON u.mc_uuid = p.uuid WHERE lower(p.gamertag) = lower(${target}) LIMIT 1`;
  if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP.");
  if (p.xuid === c.owner_xuid) throw new HttpError(400, c.institution === "government" ? `${p.gamertag} is already the President.` : `${p.gamertag} already owns ${c.name}.`);
  const old = c.owner_xuid;
  await sql`
    WITH u AS (UPDATE companies SET owner_xuid = ${p.xuid}::text, owner_user_id = ${p.user_id ? Number(p.user_id) : null}::bigint, owner_name = ${p.gamertag}::text WHERE id = ${c.id} AND owner_xuid = ${old}::text RETURNING id),
    old AS (DELETE FROM stock_holdings WHERE company_id = ${c.id} AND xuid = ${old}::text AND EXISTS (SELECT 1 FROM u) RETURNING shares, cost_cents)
    INSERT INTO stock_holdings (company_id, xuid, name, shares, cost_cents) SELECT ${c.id}::bigint, ${p.xuid}::text, ${p.gamertag}::text, shares, cost_cents FROM old
    ON CONFLICT (company_id, xuid) DO UPDATE SET shares = stock_holdings.shares + excluded.shares, name = excluded.name`;
  await sql`DELETE FROM company_members WHERE company_id = ${c.id} AND xuid = ${p.xuid}`.catch(() => {});
  if (c.institution === "government") {   // its agencies go with it (government.js)
    const ags = await sql`UPDATE companies SET owner_xuid = ${p.xuid}::text, owner_user_id = ${p.user_id ? Number(p.user_id) : null}::bigint, owner_name = ${p.gamertag}::text
                           WHERE institution = 'agency' AND status = 'active' AND id IN (SELECT company_id FROM gov_agencies WHERE gov_id = ${c.id}) RETURNING id`;
    for (const a of ags) {
      await sql`UPDATE stock_holdings SET xuid = ${p.xuid}::text, name = ${p.gamertag}::text WHERE company_id = ${Number(a.id)} AND xuid = ${old}::text`;
      await sql`DELETE FROM company_members WHERE company_id = ${Number(a.id)} AND xuid = ${p.xuid}`;
    }
    await sql`DELETE FROM gov_officials WHERE gov_id = ${c.id} AND xuid = ${p.xuid}`;
  }
  await tell(env, sql, p.xuid, c.institution === "government" ? `You're the President of ${c.name}` : `You now own ${c.name}`,
    c.institution === "government" ? `${who.name} handed the government to you. Run it in the Government app.` : `${who.name} handed ${c.name} (${INSTITUTIONS[c.institution]}) to you. Manage it in #Bank > Banks.`,
    `inst-owner-${c.id}`, c.institution === "government" ? "/gov#/desk" : "/community#bank");
  return c.institution === "government" ? `${p.gamertag} is the President now.` : `${c.name} now belongs to ${p.gamertag}.`;
}

// POST /api/bank/institutions/:id/products { id?, name, kind, color, network, weeklyFee, cashbackBp, limitPct, minScore, active }
export async function saveProduct(request, env, ctx, url, params) {
  const { sql, c } = await managed(request, env, params.id);
  if (c.institution !== "bank") throw new HttpError(400, "Only banks issue cards.");
  const b = await readJson(request);
  const pid = Math.floor(Number(b.id) || 0);
  const [cur] = pid ? await sql`SELECT * FROM bank_card_products WHERE id = ${pid} AND bank_id = ${c.id} AND deleted_at IS NULL` : [];
  if (pid && !cur) throw new HttpError(404, "That card type isn't this bank's.");
  if (!cur) {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM bank_card_products WHERE bank_id = ${c.id} AND deleted_at IS NULL`;
    if (n >= MAX_PRODUCTS) throw new HttpError(400, `A bank can offer up to ${MAX_PRODUCTS} card types. Change or hide one instead.`);
  }
  const kind = cur ? cur.kind : String(b.kind || "");
  if (!PRODUCT_KINDS.includes(kind)) throw new HttpError(400, "Pick debit, credit, charge, prepaid or business.");
  const name = await clean(sql, b.name ?? cur?.name, 28, "Card name");
  if (name.length < 3) throw new HttpError(400, "The card name needs at least 3 characters.");
  let network = b.network === undefined ? (cur?.network_id ? Number(cur.network_id) : null) : Math.floor(Number(b.network) || 0) || null;
  if (network) await activeInst(sql, network, "network");
  const row = {
    color: COLOR_RE.test(String(b.color || "")) ? String(b.color) : cur?.color || c.settings.color,
    fee: intIn(b.weeklyFee, 0, PRODUCT_FEE_MAX, cur ? num(cur.weekly_fee_cents) : 0),
    cashback: intIn(b.cashbackBp, 0, CASHBACK_MAX_BP, cur?.cashback_bp ?? 0),
    limitPct: intIn(b.limitPct, LIMIT_PCT[0], LIMIT_PCT[1], cur?.limit_pct ?? 100),
    minScore: intIn(b.minScore, 300, 850, cur?.min_score ?? 300),
    active: b.active === undefined ? (cur ? cur.active : true) : Boolean(b.active),
    invite: b.inviteOnly === undefined ? Boolean(cur?.invite_only) : Boolean(b.inviteOnly),
    perks: b.perks === undefined ? cur?.perks || "" : String(b.perks || "").trim() ? await clean(sql, b.perks, 120, "Perks") : "",
    design: b.design === undefined ? cur?.design || null : cardStyle(b.design),
  };
  if (row.design && b.design !== undefined) row.color = styleColor(row.design) || row.color;
  if (row.design?.back?.note) row.design.back.note = await clean(sql, row.design.back.note, 300, "Words on the back");
  if (cur) {
    await sql`UPDATE bank_card_products SET name = ${name}, network_id = ${network}::bigint, color = ${row.color}, weekly_fee_cents = ${row.fee}::bigint, cashback_bp = ${row.cashback}::int,
                     limit_pct = ${row.limitPct}::int, min_score = ${row.minScore}::int, active = ${row.active}::boolean,
                     invite_only = ${row.invite}::boolean, perks = ${row.perks}::text, design = ${row.design ? JSON.stringify(row.design) : null}::jsonb WHERE id = ${pid}`;
    // cards already out follow their type's network, and its name and look unless the holder renamed or designed theirs
    await sql`UPDATE bank_cards SET label = CASE WHEN label = ${cur.name}::text THEN ${name}::text ELSE label END,
                     color = ${row.color}::text, network_id = ${network}::bigint
               WHERE product_id = ${pid} AND closed_at IS NULL`;
    return json({ ok: true, message: `${name} saved.` });
  }
  await sql`INSERT INTO bank_card_products (bank_id, network_id, name, kind, color, weekly_fee_cents, cashback_bp, limit_pct, min_score, active, invite_only, perks, design)
            VALUES (${c.id}::bigint, ${network}::bigint, ${name}::text, ${kind}::text, ${row.color}::text, ${row.fee}::bigint, ${row.cashback}::int, ${row.limitPct}::int, ${row.minScore}::int, ${row.active}::boolean, ${row.invite}::boolean, ${row.perks}::text, ${row.design ? JSON.stringify(row.design) : null}::jsonb)`;
  return json({ ok: true, message: `${name} (${CARD_KINDS[kind].name.toLowerCase()}) is now offered by ${c.name}.` });
}

// Closes one card of a deleted card type, if nothing is owed on it: whatever is loaded on it goes back to the holder's
// checking (or the company's account for a business card) in the same statement. Returns true when it closed.
async function closeRetired(env, sql, cardId) {
  const [c] = await sql`SELECT c.*, p.name AS product_name, b.name AS bank_name FROM bank_cards c LEFT JOIN bank_card_products p ON p.id = c.product_id
                         LEFT JOIN companies b ON b.id = c.bank_id WHERE c.id = ${cardId}::bigint AND c.closed_at IS NULL AND c.owed_cents <= 0`;
  if (!c) return false;
  const bal = num(c.balance_cents);
  const to = c.kind === "business" && c.company_id ? (await companyAccount(sql, Number(c.company_id))).id : (await playerAccounts(sql, c.xuid)).checking.id;
  const named = `${c.label} ••${c.last4}`;
  const [r] = await sql`
    WITH u AS (UPDATE bank_cards SET closed_at = now(), is_primary = false, frozen = true, balance_cents = 0 WHERE id = ${cardId}::bigint AND closed_at IS NULL AND owed_cents <= 0 AND balance_cents = ${bal}::bigint RETURNING 1),
    d AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${bal}::bigint WHERE id = ${Number(to)}::bigint AND ${bal}::bigint > 0 AND EXISTS (SELECT 1 FROM u) RETURNING id, balance_cents),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${bal}::bigint, balance_cents, 'card load', ${`Left on ${named} (closed by the bank)`}::text FROM d RETURNING 1)
    SELECT count(*)::int AS ok FROM u`;
  if (!r?.ok) return false;
  await sql`UPDATE bank_cards SET is_primary = true WHERE id = (SELECT id FROM bank_cards WHERE xuid = ${c.xuid} AND closed_at IS NULL ORDER BY id LIMIT 1)
            AND NOT EXISTS (SELECT 1 FROM bank_cards WHERE xuid = ${c.xuid} AND closed_at IS NULL AND is_primary)`;
  await tell(env, sql, c.xuid, `${c.label} closed`, `${c.bank_name || "The bank"} stopped the ${c.product_name || c.label}, so your ${named} is closed.${bal ? ` The ${dollars(bal)} on it is back in your ${c.kind === "business" ? "company's account" : "checking"}.` : ""}`);
  return true;
}

// POST /api/bank/institutions/:id/products/:pid/delete: the bank stops a card type for everyone. Cards that owe nothing close
// now (money loaded on them goes back to the holder). Cards with money owed can't be used any more, keep their statements
// and close by themselves once paid off, so no debt disappears. Pending requests and unused invites end.
export async function deleteProduct(request, env, ctx, url, params) {
  const { sql, c } = await managed(request, env, params.id);
  if (c.institution !== "bank") throw new HttpError(400, "Only banks issue cards.");
  const pid = Math.floor(Number(params.pid) || 0);
  const [p] = await sql`UPDATE bank_card_products SET deleted_at = now(), active = false WHERE id = ${pid}::bigint AND bank_id = ${c.id} AND deleted_at IS NULL RETURNING id, name`;
  if (!p) throw new HttpError(404, "That card type isn't this bank's, or it's already deleted.");
  await sql`UPDATE bank_card_requests SET status = 'declined', decided_at = now() WHERE product_id = ${pid}::bigint AND status = 'pending'`;
  await sql`DELETE FROM bank_card_invites WHERE product_id = ${pid}::bigint AND used_at IS NULL`;
  const cards = await sql`SELECT id, xuid, label, last4, owed_cents FROM bank_cards WHERE product_id = ${pid}::bigint AND closed_at IS NULL`;
  let closed = 0, owing = 0;
  for (const k of cards) {
    if (num(k.owed_cents) <= 0 && (await closeRetired(env, sql, Number(k.id)))) { closed++; continue; }
    await sql`UPDATE bank_cards SET frozen = true, is_primary = false WHERE id = ${Number(k.id)}::bigint AND closed_at IS NULL`;
    await sql`UPDATE bank_cards SET is_primary = true WHERE id = (SELECT id FROM bank_cards WHERE xuid = ${k.xuid} AND closed_at IS NULL AND NOT frozen ORDER BY id LIMIT 1)
              AND NOT EXISTS (SELECT 1 FROM bank_cards WHERE xuid = ${k.xuid} AND closed_at IS NULL AND is_primary)`;
    await tell(env, sql, k.xuid, `${k.label} stopped`, `${c.name} stopped the ${p.name}. Your ${k.label} ••${k.last4} can't be used any more. It still owes ${dollars(num(k.owed_cents))}: pay it off as usual and the card closes by itself.`);
    owing++;
  }
  const parts = [];
  if (closed) parts.push(`${closed} card${closed === 1 ? "" : "s"} closed`);
  if (owing) parts.push(`${owing} still owe${owing === 1 ? "s" : ""} money: ${owing === 1 ? "it's" : "they're"} stopped and close${owing === 1 ? "s" : ""} once paid off`);
  return json({ ok: true, message: `${p.name} is deleted for everyone.${parts.length ? ` ${parts.join("; ")}.` : " Nobody had it."}` });
}

// POST /api/bank/institutions/:id/products/bulk: change many card types at once.
// { products: [ids], from: design, groups: ["back", ...] } copies only those groups of `from` onto each card type, or
// { restore: [{ id, design }] } puts designs back (Undo). Answers with the designs as they were, so it can be undone.
export async function bulkProducts(request, env, ctx, url, params) {
  const { sql, c } = await managed(request, env, params.id);
  if (c.institution !== "bank") throw new HttpError(400, "Only banks issue cards.");
  const b = await readJson(request);
  const rows = await sql`SELECT id, name, design FROM bank_card_products WHERE bank_id = ${c.id} AND deleted_at IS NULL`;
  const mine = new Map(rows.map((r) => [Number(r.id), r]));
  let plan;
  if (Array.isArray(b.restore)) {
    plan = b.restore.slice(0, 200).filter((x) => mine.has(Number(x?.id))).map((x) => ({ id: Number(x.id), design: x.design ? cardStyle(x.design) : null }));
  } else {
    const groups = (Array.isArray(b.groups) ? b.groups : []).filter((g) => DESIGN_GROUPS.some((d) => d.id === g));
    if (!groups.length) throw new HttpError(400, "Pick at least one thing to change.");
    const ids = [...new Set((Array.isArray(b.products) ? b.products : []).map(Number))].filter((id) => mine.has(id));
    if (!ids.length) throw new HttpError(400, "Pick at least one card type.");
    const from = cardStyle(b.from || {});
    plan = ids.map((id) => ({ id, design: mergeGroups(mine.get(id).design, from, groups) }));
  }
  const undo = [];
  for (const x of plan) {
    if (x.design?.back?.note) x.design.back.note = await clean(sql, x.design.back.note, BACK_NOTE_MAX, "Words on the back");
    undo.push({ id: x.id, design: mine.get(x.id).design || null });
    await sql`UPDATE bank_card_products SET design = ${x.design ? JSON.stringify(x.design) : null}::jsonb, color = COALESCE(${(x.design && styleColor(x.design)) || null}::text, color)
              WHERE id = ${x.id}::bigint AND bank_id = ${c.id}`;
  }
  return json({ ok: true, undo, message: `${plan.length} card type${plan.length === 1 ? "" : "s"} ${b.restore ? "put back" : "changed"}.` });
}

// POST /api/bank/institutions/:id/invites { product, to: gamertag, remove }: invite a player to an invite-only card.
export async function inviteCard(request, env, ctx, url, params) {
  const { sql, who, c } = await managed(request, env, params.id);
  const b = await readJson(request);
  const [p] = await sql`SELECT * FROM bank_card_products WHERE id = ${Math.floor(Number(b.product) || 0)}::bigint AND bank_id = ${c.id} AND deleted_at IS NULL`;
  if (!p) throw new HttpError(404, "That card type isn't this bank's.");
  const target = String(b.to || "").trim().replace(/^@/, "");
  const [pl] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${target}) LIMIT 1`;
  if (!pl) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP.");
  if (b.remove) {
    await sql`DELETE FROM bank_card_invites WHERE product_id = ${Number(p.id)} AND xuid = ${pl.xuid} AND used_at IS NULL`;
    return json({ ok: true, message: `${pl.gamertag}'s invite to ${p.name} is withdrawn.` });
  }
  const [r] = await sql`INSERT INTO bank_card_invites (product_id, xuid, name, invited_by) VALUES (${Number(p.id)}::bigint, ${pl.xuid}::text, ${pl.gamertag}::text, ${who.name}::text)
                         ON CONFLICT (product_id, xuid) DO NOTHING RETURNING id`;
  if (!r) throw new HttpError(409, `${pl.gamertag} is already invited to ${p.name}.`);
  await tell(env, sql, pl.xuid, `You're invited: ${p.name}`, `${c.name} invited you to the ${p.name}. Get it in #Bank > Cards, or /bank in game.`);
  return json({ ok: true, message: `${pl.gamertag} is invited to ${p.name}.` });
}
// POST /api/bank/card/request { product, note }: a player asks a bank for one of its invite-only cards.
export async function requestCard(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `cardreq:${who.user.id}`);
  const b = await readJson(request);
  const [p] = await sql`SELECT p.*, c.name AS bank_name, c.owner_xuid FROM bank_card_products p JOIN companies c ON c.id = p.bank_id AND c.status = 'active'
                         WHERE p.id = ${Math.floor(Number(b.product) || 0)}::bigint AND p.active`;
  if (!p) throw new HttpError(404, "That card isn't offered any more.");
  if (!p.invite_only) throw new HttpError(400, `Anyone can get the ${p.name}: no request needed.`);
  const [inv] = await sql`SELECT id FROM bank_card_invites WHERE product_id = ${Number(p.id)} AND xuid = ${who.xuid} AND used_at IS NULL`;
  if (inv) throw new HttpError(409, `You're already invited to the ${p.name}. Get it in #Bank > Cards.`);
  const note = String(b.note || "").trim() ? await clean(sql, String(b.note), 300, "Message") : "";
  const [cur] = await sql`SELECT status, decided_at FROM bank_card_requests WHERE product_id = ${Number(p.id)} AND xuid = ${who.xuid}`;
  if (cur?.status === "pending") throw new HttpError(409, `You already asked for the ${p.name}. ${p.bank_name} will answer soon.`);
  if (cur?.status === "declined" && cur.decided_at && Date.now() - new Date(cur.decided_at).getTime() < 7 * 86_400_000) throw new HttpError(429, `${p.bank_name} said no recently. You can ask again a week after.`);
  const [rq] = await sql`INSERT INTO bank_card_requests (product_id, xuid, name, note) VALUES (${Number(p.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${note}::text)
            ON CONFLICT (product_id, xuid) DO UPDATE SET status = 'pending', note = EXCLUDED.note, name = EXCLUDED.name, created_at = now(), decided_at = NULL, decided_by = NULL RETURNING id`;
  if (note) await sql`INSERT INTO bank_card_request_msgs (request_id, from_bank, body) VALUES (${Number(rq.id)}::bigint, false, ${note}::text)`;
  if (p.owner_xuid) await tell(env, sql, p.owner_xuid, `Card request: ${p.name}`, `${who.name} asked for the ${p.name}${note ? `: "${note}"` : ""}. Answer in the Galaxy Bank app > Manage > Card types.`).catch(() => {});
  return json({ ok: true, message: `Request sent. ${p.bank_name} will let you know.` });
}
// GET /api/bank/card/requests: your card requests and their chats (the bank's side shows as the bank, never the person who answered).
export async function myRequests(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const rows = await sql`SELECT r.id, r.product_id, r.status, r.created_at, r.decided_at, p.name AS product, c.name AS bank FROM bank_card_requests r
                          JOIN bank_card_products p ON p.id = r.product_id JOIN companies c ON c.id = p.bank_id WHERE r.xuid = ${who.xuid} ORDER BY r.id DESC LIMIT 30`;
  const msgs = rows.length ? await sql`SELECT request_id, from_bank, body, created_at FROM bank_card_request_msgs WHERE request_id = ANY(${rows.map((r) => Number(r.id))}::bigint[]) ORDER BY id` : [];
  return json({ ok: true, requests: rows.map((r) => ({ id: Number(r.id), productId: Number(r.product_id), product: r.product, bank: r.bank, status: r.status, at: r.created_at, decidedAt: r.decided_at,
    messages: msgs.filter((x) => Number(x.request_id) === Number(r.id)).map((x) => ({ fromBank: x.from_bank, from: x.from_bank ? r.bank : "You", body: x.body, at: x.created_at })) })) });
}
// POST /api/bank/card/requests/:id/message { message }: the player answers the bank in their request's chat.
export async function replyRequest(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `cardreq:${who.user.id}`);
  const b = await readJson(request);
  const [r] = await sql`SELECT r.*, p.name AS product, c.owner_xuid FROM bank_card_requests r JOIN bank_card_products p ON p.id = r.product_id JOIN companies c ON c.id = p.bank_id
                         WHERE r.id = ${Math.floor(Number(params.id) || 0)}::bigint AND r.xuid = ${who.xuid}`;
  if (!r) throw new HttpError(404, "That request isn't yours.");
  if (r.status !== "pending") throw new HttpError(409, "The bank already answered this request.");
  if (!String(b.message || "").trim()) throw new HttpError(400, "Type a message.");
  const text = await clean(sql, String(b.message), 300, "Message");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM bank_card_request_msgs WHERE request_id = ${Number(r.id)} AND created_at > now() - interval '1 day' AND NOT from_bank`;
  if (n >= 20) throw new HttpError(429, "That's a lot of messages today. Wait for the bank to answer.");
  await sql`INSERT INTO bank_card_request_msgs (request_id, from_bank, body) VALUES (${Number(r.id)}::bigint, false, ${text}::text)`;
  if (r.owner_xuid) await tell(env, sql, r.owner_xuid, `${who.name} replied: ${r.product}`, `${who.name}: ${text}`).catch(() => {});
  return json({ ok: true, message: "Sent." });
}
// POST /api/bank/institutions/:id/requests { request, approve?, message? }: the bank answers a card request (yes = an invite).
export async function answerRequest(request, env, ctx, url, params) {
  const { sql, who, c } = await managed(request, env, params.id);
  const b = await readJson(request);
  const [r] = await sql`SELECT r.*, p.name AS product_name FROM bank_card_requests r JOIN bank_card_products p ON p.id = r.product_id
                         WHERE r.id = ${Math.floor(Number(b.request) || 0)}::bigint AND p.bank_id = ${c.id}`;
  if (!r) throw new HttpError(404, "That request isn't this bank's.");
  const text = String(b.message || "").trim() ? await clean(sql, String(b.message), 300, "Message") : "";
  if (b.approve === undefined) {   // just a message in the request's chat, sent as the bank
    if (!text) throw new HttpError(400, "Type a message.");
    await sql`INSERT INTO bank_card_request_msgs (request_id, from_bank, body) VALUES (${Number(r.id)}::bigint, true, ${text}::text)`;
    await tell(env, sql, r.xuid, `${c.name}: about your ${r.product_name} request`, `${c.name}: ${text} Reply in #Bank > Cards > Get a card.`).catch(() => {});
    return json({ ok: true, message: `Sent as ${c.name}.` });
  }
  if (r.status !== "pending") throw new HttpError(409, "That request was already answered.");
  if (text) await sql`INSERT INTO bank_card_request_msgs (request_id, from_bank, body) VALUES (${Number(r.id)}::bigint, true, ${text}::text)`;
  const yes = Boolean(b.approve);
  await sql`UPDATE bank_card_requests SET status = ${yes ? "approved" : "declined"}, decided_by = ${who.name}, decided_at = now() WHERE id = ${Number(r.id)}`;
  if (yes) await sql`INSERT INTO bank_card_invites (product_id, xuid, name, invited_by) VALUES (${Number(r.product_id)}::bigint, ${r.xuid}::text, ${r.name}::text, ${who.name}::text)
                     ON CONFLICT (product_id, xuid) DO UPDATE SET used_at = NULL WHERE bank_card_invites.used_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bank_cards k WHERE k.product_id = EXCLUDED.product_id AND k.xuid = EXCLUDED.xuid AND k.closed_at IS NULL)`;
  await tell(env, sql, r.xuid, yes ? `Approved: ${r.product_name}` : `${r.product_name}: not this time`,
    yes ? `${c.name} approved your request. Get your ${r.product_name} in #Bank > Cards, or /bank in game.` : `${c.name} declined your request for the ${r.product_name}. You can ask again in a week.`).catch(() => {});
  return json({ ok: true, message: yes ? `${r.name} is invited to the ${r.product_name}.` : `Declined ${r.name}'s request.` });
}
// POST /api/bank/primary { bank }: the server owner picks the main bank (where every account opens; no "no bank" any more).
export async function setPrimary(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (!siteOwner(env, who.user)) throw new HttpError(403, "Only the server owner can pick the main bank.");
  const bank = await activeInst(sql, (await readJson(request)).bank, "bank");
  const cur = await settings(sql);
  await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('bank', ${JSON.stringify({ ...cur, primaryBank: bank.id })}::jsonb, ${who.user.username}::text)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  const moved = await sql`UPDATE bank_accounts SET bank_id = ${bank.id}::bigint WHERE bank_id IS NULL AND kind IN ('checking', 'savings') RETURNING id`;
  return json({ ok: true, message: `${bank.name} is the main bank. ${moved.length} accounts moved there.` });
}

// POST /api/bank/switch { bank: id | null }: moves your checking and savings to a bank (null: back to Galaxy Bank).
export async function switchBank(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bankswitch:${who.user.id}`);
  const body = await readJson(request);
  const id = Math.floor(Number(body.bank) || 0) || null;
  if (!id) throw new HttpError(400, "Pick a bank.");
  const bank = await activeInst(sql, id, "bank");
  await playerAccounts(sql, who.xuid);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM bank_loans WHERE xuid = ${who.xuid} AND kind = 'personal' AND status <> 'paid'`;
  if (n) throw new HttpError(409, "Pay off your personal loans before you change banks.");
  const debit = await sql`SELECT 1 AS x FROM bank_cards WHERE xuid = ${who.xuid} AND closed_at IS NULL AND kind = 'debit' AND bank_id IS DISTINCT FROM ${id}::bigint LIMIT 1`;
  if (debit.length) throw new HttpError(409, "Close the debit cards from your old bank first (a debit card belongs to the bank that holds your checking).");
  await sql`UPDATE bank_accounts SET bank_id = ${id}::bigint WHERE xuid = ${who.xuid} AND kind IN ('checking', 'savings')`;
  await tell(env, sql, [bank.owner_xuid], "New customer", `${who.name} moved their accounts to ${bank.name}.`);
  return json({ ok: true, message: `Your checking and savings are now at ${bank.name}. Your money and account numbers stay the same.` });
}

// ---------- cards ----------
export async function cardsOf(sql, xuid) {
  return sql`SELECT c.*, b.name AS bank_name, n.name AS network_name, co.name AS company_name, p.cashback_bp, p.weekly_fee_cents, p.limit_pct, p.perks, p.design AS product_design, p.name AS product_name, p.deleted_at AS retired_at,
                    (SELECT COALESCE(sum(t.cents), 0) FROM bank_card_tx t WHERE t.card_id = c.id AND t.kind = 'charge' AND t.created_at >= date_trunc('day', now())) AS spent_today,
                    (SELECT balance_cents FROM bank_accounts a WHERE a.kind = 'company' AND a.company_id = c.company_id) AS company_balance
               FROM bank_cards c LEFT JOIN companies b ON b.id = c.bank_id LEFT JOIN companies n ON n.id = c.network_id
               LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN bank_card_products p ON p.id = c.product_id
              WHERE c.xuid = ${xuid} AND c.closed_at IS NULL ORDER BY c.is_primary DESC, c.id`;
}
export const spendOf = (c, checking) => {
  const can = cardSpend(c.kind, { checking, limit: num(c.limit_cents), owed: num(c.owed_cents), balance: num(c.balance_cents), company: num(c.company_balance) });
  return c.daily_limit_cents == null ? can : Math.max(0, Math.min(can, num(c.daily_limit_cents) - num(c.spent_today)));
};
export function shapeCard(c, checking) {
  if (!c) return null;
  const owed = num(c.owed_cents), limit = hasCredit(c.kind) ? num(c.limit_cents) : 0;
  return {
    id: Number(c.id), last4: c.last4, kind: c.kind, kindName: CARD_KINDS[c.kind]?.name || c.kind, from: CARD_KINDS[c.kind]?.from || "", label: c.label, color: c.color,
    design: cardStyle(c.product_design), typeName: c.product_name || null, productId: c.product_id ? Number(c.product_id) : null,   // the bank designs each card type; every card of it looks the same
    bank: c.bank_name || "Bank", network: c.network_name || null, perks: c.perks || "", dailyLimit: c.daily_limit_cents == null ? null : num(c.daily_limit_cents), spentToday: num(c.spent_today), company: c.company_id ? { id: Number(c.company_id), name: c.company_name } : null,
    primary: c.is_primary, limit, owed, balance: num(c.balance_cents), mode: c.mode, frozen: c.frozen,
    available: c.frozen ? 0 : spendOf(c, checking), creditLeft: Math.max(0, limit - owed), cashbackBp: c.cashback_bp || 0, weeklyFee: num(c.weekly_fee_cents),
    statement: num(c.statement_cents), statementPaid: num(c.statement_paid_cents), dueAt: c.statement_due_at,
    minimum: c.statement_due_at ? Math.max(0, cardMinimum(num(c.statement_cents)) - num(c.statement_paid_cents)) : 0,
    nextStatement: c.next_statement_at, opened: c.created_at,
    retired: Boolean(c.retired_at),   // the bank deleted this card type: it can't be used, and closes once nothing is owed
  };
}
async function freshLast4(sql, xuid) {
  for (let i = 0; i < 20; i++) {
    const f = last4();
    const [x] = await sql`SELECT 1 AS x FROM bank_cards WHERE xuid = ${xuid} AND last4 = ${f} AND closed_at IS NULL`;
    if (!x) return f;
  }
  throw new HttpError(500, "Couldn't make a card number. Try again.");
}
async function myCard(sql, xuid, id) {
  const rows = await cardsOf(sql, xuid);
  const c = id ? rows.find((r) => Number(r.id) === Math.floor(Number(id))) : rows[0];
  if (!c) throw new HttpError(404, rows.length ? "That isn't one of your cards." : "You don't have a card yet.");
  return c;
}
// The credit limit a card gets from the holder's score.
const limitFor = (kind, band, limitPct = 100) => (kind === "combo" ? band.card : kind === "credit" || kind === "charge" ? Math.round((band.card * limitPct) / 100) : 0);

// POST /api/bank/card { action, card, product, company, mode, amount }
//   open (product: "galaxy" | "galaxy-debit" | product id; company for a business card), mode, freeze, unfreeze, replace,
//   primary, close, load, unload. Without `card`, the action is for your main card.
export async function cardAction(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bank:card:${who.user.id}`);
  const body = await readJson(request);
  const cfg = await settings(sql);
  const action = String(body.action || "");
  const { checking } = await playerAccounts(sql, who.xuid);
  if (action === "open") return openCard(env, sql, who, body, cfg, checking);
  const c = await myCard(sql, who.xuid, body.card);
  const id = Number(c.id);
  const named = `${c.label} ••${c.last4}`;
  if (c.retired_at && !["close", "unload"].includes(action))
    throw new HttpError(409, `${c.bank_name || "The bank"} stopped the ${c.product_name || c.label}. Pay off what's owed and it closes by itself.`);
  if (action === "mode") {
    const mode = body.mode === "backup" ? "backup" : "first";
    await sql`UPDATE bank_cards SET mode = ${mode}::text WHERE id = ${id}`;
    return json({ ok: true, message: mode === "first" ? `${named} now pays first, before your cash.` : `${named} now pays only when your cash runs short.` });
  }
  if (action === "freeze" || action === "unfreeze") {
    await sql`UPDATE bank_cards SET frozen = ${action === "freeze"}::boolean WHERE id = ${id}`;
    return json({ ok: true, message: action === "freeze" ? `${named} is frozen. Nothing can be paid with it until you unfreeze it.` : `${named} is unfrozen.` });
  }
  if (action === "replace") {
    const four = await freshLast4(sql, who.xuid);
    await sql`UPDATE bank_cards SET last4 = ${four}::text WHERE id = ${id}`;
    return json({ ok: true, last4: four, card: id, message: `New card number ending ${four}. The old card no longer works. Get the new one in game with /bank > Cards.` });
  }
  if (action === "primary") {
    await sql`UPDATE bank_cards SET is_primary = (id = ${id}::bigint) WHERE xuid = ${who.xuid} AND closed_at IS NULL`;
    return json({ ok: true, message: `${named} is now your main card. It pays first when you carry more than one.` });
  }
  if (action === "limit") {
    const v = body.amount == null || body.amount === "" ? null : Math.round(Number(body.amount));
    if (v != null && !(v >= 0 && v <= DAILY_LIMIT_MAX)) throw new HttpError(400, `Pick a daily limit up to ${dollars(DAILY_LIMIT_MAX)}, or none.`);
    await sql`UPDATE bank_cards SET daily_limit_cents = ${v}::bigint WHERE id = ${id}`;
    return json({ ok: true, message: v == null ? `${named} has no daily limit.` : `${named} can spend up to ${dollars(v)} a day.` });
  }
  if (action === "load" || action === "unload") {
    if (c.kind !== "prepaid") throw new HttpError(400, "Only prepaid cards are loaded.");
    const cents = amountOf(body.amount);
    const [r] = action === "load" ? await sql`
      WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${cents}::bigint WHERE id = ${Number(checking.id)}::bigint AND balance_cents >= ${cents}::bigint RETURNING id, balance_cents),
      t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${-cents}::bigint, balance_cents, 'card load', ${`Loaded ${named}`}::text FROM d RETURNING 1),
      u AS (UPDATE bank_cards SET balance_cents = balance_cents + ${cents}::bigint WHERE id = ${id} AND EXISTS (SELECT 1 FROM d) RETURNING 1),
      l AS (INSERT INTO bank_card_tx (xuid, card_id, kind, cents, merchant) SELECT ${who.xuid}::text, ${id}::bigint, 'load', ${cents}::bigint, 'Loaded from checking' FROM d RETURNING 1)
      SELECT count(*)::int AS ok FROM d` : await sql`
      WITH u AS (UPDATE bank_cards SET balance_cents = balance_cents - ${cents}::bigint WHERE id = ${id} AND balance_cents >= ${cents}::bigint RETURNING 1),
      d AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${cents}::bigint WHERE id = ${Number(checking.id)}::bigint AND EXISTS (SELECT 1 FROM u) RETURNING id, balance_cents),
      t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${cents}::bigint, balance_cents, 'card load', ${`Back from ${named}`}::text FROM d RETURNING 1),
      l AS (INSERT INTO bank_card_tx (xuid, card_id, kind, cents, merchant) SELECT ${who.xuid}::text, ${id}::bigint, 'unload', ${cents}::bigint, 'Moved to checking' FROM d RETURNING 1)
      SELECT count(*)::int AS ok FROM u`;
    if (!r?.ok) throw new HttpError(409, action === "load" ? `Your checking doesn't have ${dollars(cents)}.` : `The card doesn't have ${dollars(cents)}.`);
    return json({ ok: true, message: action === "load" ? `Loaded ${dollars(cents)} onto ${named}.` : `Moved ${dollars(cents)} back to your checking.` });
  }
  if (action === "close") {
    if (num(c.owed_cents) > 0) throw new HttpError(409, `Pay off the ${dollars(num(c.owed_cents))} owed on ${named} first.`);
    const bal = num(c.balance_cents);
    const [r] = await sql`
      WITH u AS (UPDATE bank_cards SET closed_at = now(), is_primary = false, balance_cents = 0 WHERE id = ${id} AND closed_at IS NULL AND owed_cents <= 0 AND balance_cents = ${bal}::bigint RETURNING 1),
      d AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${bal}::bigint WHERE id = ${Number(checking.id)}::bigint AND ${bal}::bigint > 0 AND EXISTS (SELECT 1 FROM u) RETURNING id, balance_cents),
      t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${bal}::bigint, balance_cents, 'card load', ${`Left on ${named} (closed)`}::text FROM d RETURNING 1)
      SELECT count(*)::int AS ok FROM u`;
    if (!r?.ok) throw new HttpError(409, "The card changed. Try again.");
    await sql`UPDATE bank_cards SET is_primary = true WHERE id = (SELECT id FROM bank_cards WHERE xuid = ${who.xuid} AND closed_at IS NULL ORDER BY id LIMIT 1)
              AND NOT EXISTS (SELECT 1 FROM bank_cards WHERE xuid = ${who.xuid} AND closed_at IS NULL AND is_primary)`;
    return json({ ok: true, message: `${named} is closed${bal ? ` and the ${dollars(bal)} on it is back in your checking` : ""}.` });
  }
  throw new HttpError(400, "Unknown card action.");
}

async function openCard(env, sql, who, body, cfg, checking) {
  if (!cfg.cardsOn) throw new HttpError(403, "The bank isn't giving out new cards right now.");
  const held = await cardsOf(sql, who.xuid);
  if (held.length >= MAX_CARDS) throw new HttpError(400, `You can carry up to ${MAX_CARDS} cards. Close one first.`);
  const { score, band: b } = await scoreOf(sql, who.xuid);
  const pick = String(body.product ?? "galaxy");
  let row;
  if ((pick === "galaxy" || pick === "galaxy-debit") && (await primaryBank(sql))) throw new HttpError(400, "Pick one of the banks' cards.");
  if (pick === "galaxy" || pick === "galaxy-debit") {
    const kind = pick === "galaxy" ? "combo" : "debit";
    if (held.some((c) => !c.bank_id && c.kind === kind)) throw new HttpError(409, `You already have that card.`);
    if (kind === "debit" && (await bankOf(sql, who.xuid))) throw new HttpError(400, "Your accounts are at another bank: get its debit card instead.");
    row = { kind, label: kind === "combo" ? "Bank Card" : "Debit Card", color: "#2457eb", product: null, bank: null, network: null, company: null, limit: limitFor(kind, b), fee: 0 };
  } else {
    const [p] = await sql`SELECT p.*, c.name AS bank_name, c.status AS bank_status, c.inst_settings FROM bank_card_products p JOIN companies c ON c.id = p.bank_id WHERE p.id = ${Math.floor(Number(pick) || 0)}::bigint`;
    if (!p || !p.active || p.bank_status !== "active") throw new HttpError(404, "That card isn't offered any more.");
    if (instSettings({ institution: "bank", inst_settings: p.inst_settings }).cardsOn === false) throw new HttpError(403, `${p.bank_name} isn't giving out new cards right now.`);
    if (p.invite_only) {
      const [inv] = await sql`SELECT id FROM bank_card_invites WHERE product_id = ${Number(p.id)} AND xuid = ${who.xuid} AND used_at IS NULL`;
      if (!inv) throw new HttpError(403, `${p.name} is invite only. ${p.bank_name} chooses who gets one.`);
    } else if (score < p.min_score) throw new HttpError(403, `${p.name} needs a credit score of ${p.min_score} or more. Yours is ${score}.`);
    if (held.some((c) => Number(c.product_id) === Number(p.id) && (p.kind !== "business" || Number(c.company_id) === Math.floor(Number(body.company) || 0)))) throw new HttpError(409, `You already have a ${p.name}.`);
    let company = null;
    if (p.kind === "debit") {
      const mine = await bankOf(sql, who.xuid);
      if (!mine || mine.id !== Number(p.bank_id)) throw new HttpError(403, `A debit card spends your checking, so it needs your accounts at ${p.bank_name}. Move them there first (Banks tab).`);
    }
    if (p.kind === "business") {
      const co = await runsCompany(sql, who, body.company);
      company = co.id;
    }
    row = { kind: p.kind, label: p.name, color: p.color, product: Number(p.id), bank: Number(p.bank_id), network: p.network_id ? Number(p.network_id) : null, company, limit: limitFor(p.kind, b, p.limit_pct), fee: num(p.weekly_fee_cents), bankName: p.bank_name };
  }
  // the first week's fee, from checking to the bank
  if (row.fee > 0) {
    const bankAcct = await companyAccount(sql, row.bank);
    const ok = await transfer(sql, checking.id, bankAcct.id, row.fee, { kindOut: "card fee", kindIn: "card fee", memoOut: `${row.label}: first week's fee`, memoIn: `${row.label} fee from ${who.name}` });
    if (ok === null) throw new HttpError(409, `${row.label} costs ${dollars(row.fee)} a week, taken from your checking. Your checking doesn't have that.`);
  }
  const four = await freshLast4(sql, who.xuid);
  const primary = held.length === 0;
  const [c] = await sql`INSERT INTO bank_cards (xuid, name, last4, limit_cents, kind, product_id, bank_id, network_id, company_id, label, color, is_primary, mode, fee_at)
                         VALUES (${who.xuid}::text, ${who.name}::text, ${four}::text, ${row.limit}::bigint, ${row.kind}::text, ${row.product}::bigint, ${row.bank}::bigint, ${row.network}::bigint,
                                 ${row.company}::bigint, ${row.label}::text, ${row.color}::text, ${primary}::boolean, 'first', now()) RETURNING id`;
  if (row.product) await sql`UPDATE bank_card_invites SET used_at = now() WHERE product_id = ${row.product}::bigint AND xuid = ${who.xuid} AND used_at IS NULL`;
  const what = row.kind === "prepaid" ? " Load money onto it from your checking." : hasCredit(row.kind) ? ` Credit line: ${dollars(row.limit)}.` : "";
  return json({ ok: true, card: Number(c.id), last4: four, message: `Your ${row.label} ending ${four} is ready.${what} Get it in game with /bank > Cards.` });
}

// Pays what's owed on a card from checking (up to `cents`, or all of it). Returns how much was paid.
export async function payCard(sql, card, cents, memo) {
  if (!card || num(card.owed_cents) <= 0) return 0;
  const { checking } = await playerAccounts(sql, card.xuid);
  const id = Number(card.id);
  const want = Math.min(num(card.owed_cents), cents ?? num(card.owed_cents));
  const [r] = await sql`
    WITH cur AS (SELECT a.id, LEAST(a.balance_cents, ${want}::bigint, (SELECT owed_cents FROM bank_cards WHERE id = ${id}::bigint)) AS amt FROM bank_accounts a WHERE a.id = ${Number(checking.id)}::bigint FOR UPDATE),
    a AS (UPDATE bank_accounts b SET balance_cents = b.balance_cents - cur.amt FROM cur WHERE b.id = cur.id AND cur.amt > 0 RETURNING b.id, b.balance_cents, cur.amt),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, -amt, balance_cents, 'card payment', ${memo}::text FROM a RETURNING 1),
    c AS (UPDATE bank_cards SET owed_cents = owed_cents - (SELECT amt FROM a), statement_paid_cents = CASE WHEN statement_due_at IS NULL THEN 0 ELSE statement_paid_cents + (SELECT amt FROM a) END
           WHERE id = ${id}::bigint AND EXISTS (SELECT 1 FROM a) RETURNING 1),
    l AS (INSERT INTO bank_card_tx (xuid, card_id, kind, cents, merchant) SELECT ${card.xuid}::text, ${id}::bigint, 'payment', amt, ${memo}::text FROM a RETURNING 1)
    SELECT COALESCE((SELECT amt FROM a), 0)::bigint AS paid`;
  return num(r?.paid);
}
// POST /api/bank/card/pay { card, amount }   (empty amount: pay everything owed)
export async function cardPay(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bank:cpay:${who.user.id}`);
  const body = await readJson(request);
  const c = await myCard(sql, who.xuid, body.card);
  const cents = body.amount == null || body.amount === "" ? null : amountOf(body.amount);
  const paid = await payCard(sql, c, cents, `${c.label} payment`);
  if (!paid) throw new HttpError(409, "Nothing was paid: either the card owes nothing, or your checking is empty.");
  if (c.retired_at) {
    const closed = await closeRetired(env, sql, Number(c.id));
    if (closed) return json({ ok: true, message: `Paid ${dollars(paid)}. ${c.label} ••${c.last4} is paid off and now closed.` });
  } else if (c.kind === "charge" && c.frozen) await sql`UPDATE bank_cards SET frozen = false WHERE id = ${Number(c.id)} AND owed_cents <= 0`;
  return json({ ok: true, message: `Paid ${dollars(paid)} toward your ${c.label} ••${c.last4}.` });
}

// Puts one purchase on a card, from where that card pays (anything it can't cover is owed on the card). The same ref
// never counts twice (bank_card_tx.ref is unique, so a second run of the same charge fails as a whole). Returns the
// card row when the charge is new, else null.
export async function applyCharge(sql, xuid, last4v, cents, merchant, ref) {
  const rows = await cardsOf(sql, xuid);
  const c = (last4v ? rows.find((r) => r.last4 === String(last4v)) : null) || rows[0];
  if (!c) return null;
  const id = Number(c.id);
  const memo = `${c.label}: ${merchant}`.slice(0, 140);
  const m = merchant.slice(0, 80);
  let src = null;
  if (c.kind === "combo" || c.kind === "debit") src = Number((await playerAccounts(sql, xuid)).checking.id);
  else if (c.kind === "business" && c.company_id) {
    const [co] = await sql`SELECT a.id FROM bank_accounts a JOIN companies k ON k.id = a.company_id AND k.status = 'active' WHERE a.kind = 'company' AND a.company_id = ${Number(c.company_id)}`;
    src = co ? Number(co.id) : null;
  }
  let r;
  if (src) {
    [r] = await sql`
      WITH cur AS (SELECT id, LEAST(balance_cents, ${cents}::bigint) AS amt FROM bank_accounts WHERE id = ${src}::bigint AND NOT EXISTS (SELECT 1 FROM bank_card_tx WHERE ref = ${ref}::text) FOR UPDATE),
      a AS (UPDATE bank_accounts b SET balance_cents = b.balance_cents - cur.amt FROM cur WHERE b.id = cur.id AND cur.amt > 0 RETURNING b.id, b.balance_cents, cur.amt),
      t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, -amt, balance_cents, 'card', ${memo}::text FROM a RETURNING 1),
      c AS (UPDATE bank_cards SET owed_cents = owed_cents + (${cents}::bigint - COALESCE((SELECT amt FROM a), 0)) WHERE id = ${id}::bigint AND EXISTS (SELECT 1 FROM cur) RETURNING 1),
      l AS (INSERT INTO bank_card_tx (xuid, card_id, kind, cents, from_checking, on_credit, merchant, ref)
            SELECT ${xuid}::text, ${id}::bigint, 'charge', ${cents}::bigint, COALESCE((SELECT amt FROM a), 0), ${cents}::bigint - COALESCE((SELECT amt FROM a), 0), ${m}::text, ${ref}::text
             WHERE EXISTS (SELECT 1 FROM cur) RETURNING 1)
      SELECT (SELECT count(*) FROM l)::int AS fresh`;
  } else if (c.kind === "prepaid") {
    [r] = await sql`
      WITH cur AS (SELECT id, LEAST(balance_cents, ${cents}::bigint) AS amt FROM bank_cards WHERE id = ${id}::bigint AND NOT EXISTS (SELECT 1 FROM bank_card_tx WHERE ref = ${ref}::text) FOR UPDATE),
      c AS (UPDATE bank_cards k SET balance_cents = k.balance_cents - cur.amt, owed_cents = k.owed_cents + (${cents}::bigint - cur.amt) FROM cur WHERE k.id = cur.id RETURNING cur.amt),
      l AS (INSERT INTO bank_card_tx (xuid, card_id, kind, cents, from_checking, on_credit, merchant, ref)
            SELECT ${xuid}::text, ${id}::bigint, 'charge', ${cents}::bigint, amt, ${cents}::bigint - amt, ${m}::text, ${ref}::text FROM c RETURNING 1)
      SELECT (SELECT count(*) FROM l)::int AS fresh`;
  } else {   // credit (or a business card whose company closed): all of it on the card
    [r] = await sql`
      WITH c AS (UPDATE bank_cards SET owed_cents = owed_cents + ${cents}::bigint WHERE id = ${id}::bigint AND NOT EXISTS (SELECT 1 FROM bank_card_tx WHERE ref = ${ref}::text) RETURNING 1),
      l AS (INSERT INTO bank_card_tx (xuid, card_id, kind, cents, from_checking, on_credit, merchant, ref)
            SELECT ${xuid}::text, ${id}::bigint, 'charge', ${cents}::bigint, 0, ${cents}::bigint, ${m}::text, ${ref}::text FROM c RETURNING 1)
      SELECT (SELECT count(*) FROM l)::int AS fresh`;
  }
  if (!r?.fresh) return null;
  await afterCharge(sql, c, cents).catch((e) => console.error("card cashback/network fee failed", e));
  return c;
}
// The bank's side of a purchase: cashback to the holder and the network's fee, both from the bank's account (skipped
// when it doesn't have the money).
async function afterCharge(sql, c, cents) {
  if (!c.bank_id) return;
  const bankAcct = await companyAccount(sql, Number(c.bank_id), c.bank_name || "");
  const back = Math.floor((cents * (c.cashback_bp || 0)) / 10_000);
  if (back > 0) {
    const to = c.kind === "business" && c.company_id ? (await companyAccount(sql, Number(c.company_id))).id : (await playerAccounts(sql, c.xuid)).checking.id;
    await transfer(sql, bankAcct.id, to, back, { kindOut: "cashback", kindIn: "cashback", memoOut: `Cashback on ${c.label} ••${c.last4}`, memoIn: `Cashback from ${c.label}` });
  }
  if (c.network_id) {
    const [n] = await sql`SELECT * FROM companies WHERE id = ${Number(c.network_id)} AND status = 'active' AND institution = 'network'`;
    const fee = n ? Math.floor((cents * instSettings(n).feeBp) / 10_000) : 0;
    if (fee > 0) {
      const netAcct = await companyAccount(sql, Number(n.id), n.name);
      await transfer(sql, bankAcct.id, netAcct.id, fee, { kindOut: "network fee", kindIn: "network fee", memoOut: `${n.name} fee on a ${c.label} purchase`, memoIn: `Fee from ${c.bank_name || "a bank"}` });
    }
  }
}

// Every few minutes: statements, autopay, interest and fees, weekly card fees, and limits that follow the score.
export async function cardCron(env, sql) {
  // cards of a deleted card type close once they owe nothing
  const paidOff = await sql`SELECT c.id FROM bank_cards c JOIN bank_card_products p ON p.id = c.product_id
                             WHERE c.closed_at IS NULL AND p.deleted_at IS NOT NULL AND c.owed_cents <= 0 LIMIT 50`;
  for (const r of paidOff) await closeRetired(env, sql, Number(r.id));
  await sql`UPDATE bank_cards SET next_statement_at = now() + make_interval(days => ${CARD_STATEMENT_DAYS}::int) WHERE closed_at IS NULL AND next_statement_at <= now() AND statement_due_at IS NULL AND owed_cents <= 0`;
  const fresh = await sql`UPDATE bank_cards SET statement_cents = owed_cents, statement_paid_cents = 0, statement_due_at = now() + make_interval(days => ${CARD_GRACE_DAYS}::int), next_statement_at = now() + make_interval(days => ${CARD_STATEMENT_DAYS}::int)
                            WHERE closed_at IS NULL AND next_statement_at <= now() AND statement_due_at IS NULL AND owed_cents > 0 RETURNING xuid, label, last4, statement_cents`;
  for (const c of fresh) await tell(env, sql, c.xuid, `${c.label} statement`, `Your ${c.label} ••${c.last4} statement is ${dollars(num(c.statement_cents))}, due in ${CARD_GRACE_DAYS} days. It's paid from your checking on the due date.`);
  const due = await sql`SELECT * FROM bank_cards WHERE statement_due_at IS NOT NULL AND statement_due_at <= now() LIMIT 40`;
  for (const c of due) {
    const left = Math.max(0, num(c.statement_cents) - num(c.statement_paid_cents));
    if (left > 0) await payCard(sql, c, left, `${c.label} autopay`);
    const [now] = await sql`SELECT * FROM bank_cards WHERE id = ${Number(c.id)}`;
    const paidTotal = num(now.statement_paid_cents), st = num(now.statement_cents);
    const remainder = Math.max(0, Math.min(num(now.owed_cents), st - paidTotal));
    let extra = 0, kind = null;
    if (paidTotal >= st) kind = "card_paid";
    else if (c.kind === "charge") {   // a charge card must be paid in full: a fee, and it's frozen until it is
      extra = Math.max(CHARGE_LATE_MIN, Math.round((remainder * CHARGE_LATE_BP) / 10_000));
      kind = "card_late";
    } else {
      extra = Math.round((remainder * CARD_INTEREST_BP) / 10_000);
      if (paidTotal < cardMinimum(st)) { extra += CARD_LATE_FEE; kind = "card_late"; }
    }
    const freeze = c.kind === "charge" && kind === "card_late";
    const [done] = await sql`UPDATE bank_cards SET owed_cents = owed_cents + ${extra}::bigint, statement_cents = 0, statement_paid_cents = 0, statement_due_at = NULL, frozen = frozen OR ${freeze}::boolean
                              WHERE id = ${Number(c.id)} AND statement_due_at IS NOT NULL AND statement_due_at <= now() RETURNING id`;
    if (!done) continue;
    if (extra) await sql`INSERT INTO bank_card_tx (xuid, card_id, kind, cents, merchant) VALUES (${c.xuid}::text, ${Number(c.id)}::bigint, ${kind === "card_late" ? "fee" : "interest"}::text, ${extra}::bigint, ${kind === "card_late" ? "Interest and late fee" : "Interest"}::text)`;
    if (kind === "card_paid") {
      const [recent] = await sql`SELECT 1 AS x FROM bank_credit_events WHERE xuid = ${c.xuid} AND kind = 'card_paid' AND created_at > now() - interval '6 days'`;
      if (!recent) await addEvent(sql, c.xuid, "card_paid", `Statement of ${dollars(st)}`);
    } else if (kind === "card_late") {
      await addEvent(sql, c.xuid, "card_late", `Statement of ${dollars(st)}`);
      await tell(env, sql, c.xuid, `${c.label} payment missed`, freeze ? `A charge card is paid in full every week. Your checking couldn't cover it, so a ${dollars(extra)} fee was added and the card is frozen until you pay it in #Bank.`
        : `Your checking couldn't cover the minimum payment, so ${dollars(extra)} in interest and fees was added. Pay your card in #Bank.`);
    }
    if (hasCredit(c.kind)) {
      const { band: b } = await scoreOf(sql, c.xuid);
      const [p] = c.product_id ? await sql`SELECT limit_pct FROM bank_card_products WHERE id = ${Number(c.product_id)}` : [];
      await sql`UPDATE bank_cards SET limit_cents = ${limitFor(c.kind, b, p?.limit_pct ?? 100)}::bigint WHERE id = ${Number(c.id)}`;
    }
  }
  // weekly fees: from checking to the bank (owed on the card when checking is short)
  const fees = await sql`SELECT c.id, c.xuid, c.label, c.last4, c.bank_id, p.weekly_fee_cents FROM bank_cards c JOIN bank_card_products p ON p.id = c.product_id
                          WHERE c.closed_at IS NULL AND p.deleted_at IS NULL AND p.weekly_fee_cents > 0 AND (c.fee_at IS NULL OR c.fee_at <= now() - interval '7 days') LIMIT 50`;
  for (const f of fees) {
    const [claim] = await sql`UPDATE bank_cards SET fee_at = now() WHERE id = ${Number(f.id)} AND (fee_at IS NULL OR fee_at <= now() - interval '7 days') RETURNING id`;
    if (!claim) continue;
    const fee = num(f.weekly_fee_cents);
    const { checking } = await playerAccounts(sql, f.xuid);
    const bankAcct = await companyAccount(sql, Number(f.bank_id));
    const ok = await transfer(sql, checking.id, bankAcct.id, fee, { kindOut: "card fee", kindIn: "card fee", memoOut: `${f.label} weekly fee`, memoIn: `${f.label} weekly fee` });
    if (ok === null) {
      await sql`UPDATE bank_cards SET owed_cents = owed_cents + ${fee}::bigint WHERE id = ${Number(f.id)}`;
      await sql`INSERT INTO bank_card_tx (xuid, card_id, kind, cents, merchant) VALUES (${f.xuid}::text, ${Number(f.id)}::bigint, 'fee', ${fee}::bigint, 'Weekly card fee')`;
    }
  }
}

// ---------- ATMs and branches ----------
// Cash in and out of the bank needs an ATM or a branch once at least one is in the world (and the switch is on).
export async function cashRule(sql, place) {
  const cfg = await settings(sql);
  if (place || cfg.cashAtAtm === false) return;
  const [x] = await sql`SELECT 1 AS x FROM bank_places LIMIT 1`;
  if (x) throw new HttpError(403, "Cash goes in and out of the bank at an ATM or a bank branch. Find one in game (sending money and paying with cards work anywhere).");
}
// The fee another bank charges at its ATM. Returns { fee, bank } (fee 0 when it's your own bank's ATM, or none is set).
export async function atmFee(sql, place, xuid) {
  if (!place || place.kind !== "atm" || !place.bank) return { fee: 0, bank: null };
  const [b] = await sql`SELECT * FROM companies WHERE id = ${place.bank} AND status = 'active' AND institution = 'bank'`;
  if (!b) return { fee: 0, bank: null };
  const mine = await bankOf(sql, xuid);
  if (mine && mine.id === Number(b.id)) return { fee: 0, bank: b };
  return { fee: instSettings(b).atmFee, bank: b };
}
async function pluginOnly(request, env) {
  const { checkSecret } = await import("./plugin.js");
  await checkSecret(request, env);
  return getDb(env);
}
// POST /api/plugin/bank/places { places: [{ key, kind, bank, dim, x, y, z }] }: every ATM and branch counter in the world.
export async function pluginPlaces(request, env) {
  const sql = await pluginOnly(request, env);
  const body = await readJson(request, 262144);
  const list = (Array.isArray(body.places) ? body.places : []).slice(0, 2000).map((p) => ({
    key: String(p?.key || "").slice(0, 80), kind: p?.kind === "branch" ? "branch" : "atm", bank: Math.floor(Number(p?.bank) || 0) || null,
    dim: String(p?.dim || "overworld").slice(0, 20), x: Math.round(Number(p?.x) || 0), y: Math.round(Number(p?.y) || 0), z: Math.round(Number(p?.z) || 0),
  })).filter((p) => p.key);
  const banks = new Set((await sql`SELECT id FROM companies WHERE institution = 'bank' AND status = 'active'`).map((r) => Number(r.id)));
  await sql`DELETE FROM bank_places WHERE NOT (key = ANY(${list.map((p) => p.key)}::text[]))`;
  for (const p of list) {
    await sql`INSERT INTO bank_places (key, kind, bank_id, dim, x, y, z) VALUES (${p.key}, ${p.kind}, ${banks.has(p.bank) ? p.bank : null}::bigint, ${p.dim}, ${p.x}::int, ${p.y}::int, ${p.z}::int)
              ON CONFLICT (key) DO UPDATE SET kind = excluded.kind, bank_id = excluded.bank_id, dim = excluded.dim, x = excluded.x, y = excluded.y, z = excluded.z, updated_at = now()`;
  }
  return json({ ok: true, count: list.length });
}

// ---------- standing orders ----------
// POST /api/bank/standing { to, amount, every, memo }: pays a player or a company from your checking every few days.
export async function addStanding(request, env) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `bank:so:${who.user.id}`);
  const body = await readJson(request);
  const cents = amountOf(body.amount);
  const every = Number(body.every);
  if (!STANDING_DAYS.includes(every)) throw new HttpError(400, `Pick every ${STANDING_DAYS.join(", ")} days.`);
  const memo = String(body.memo || "").trim() ? await clean(sql, body.memo, 60, "Note") : "";
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM bank_standing WHERE xuid = ${who.xuid} AND active`;
  if (n >= MAX_STANDING) throw new HttpError(400, `You can have ${MAX_STANDING} standing orders. Cancel one first.`);
  const target = String(body.to || "").trim();
  let toXuid = null, toCompany = null, toName;
  const tick = /^\$([A-Za-z]{2,5})$/.exec(target);
  if (tick) {
    const [co] = await sql`SELECT id, name, ticker FROM companies WHERE status = 'active' AND upper(ticker) = upper(${tick[1]})`;
    if (!co) throw new HttpError(404, "No company has that ticker.");
    await assertBanked(sql, Number(co.id), co.name);
    toCompany = Number(co.id); toName = `${co.name} ($${co.ticker})`;
  } else {
    const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${target.replace(/^@/, "")}) LIMIT 1`;
    if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP. For a company, type its ticker with a $, like $GLXY.");
    if (p.xuid === who.xuid) throw new HttpError(400, "That's you.");
    toXuid = p.xuid; toName = p.gamertag;
  }
  await sql`INSERT INTO bank_standing (xuid, to_xuid, to_company, to_name, cents, every_days, memo, next_at)
            VALUES (${who.xuid}::text, ${toXuid}::text, ${toCompany}::bigint, ${toName}::text, ${cents}::bigint, ${every}::int, ${memo}::text, now())`;
  return json({ ok: true, message: `Standing order set: ${dollars(cents)} to ${toName} every ${every === 1 ? "day" : `${every} days`}, starting today.` });
}
// POST /api/bank/standing/:id/cancel
export async function cancelStanding(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const [r] = await sql`UPDATE bank_standing SET active = false WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND xuid = ${who.xuid} AND active RETURNING to_name`;
  if (!r) throw new HttpError(404, "That standing order isn't active.");
  return json({ ok: true, message: `Standing order to ${r.to_name} cancelled.` });
}
export const shapeStanding = (s) => ({ id: Number(s.id), to: s.to_name, cents: num(s.cents), every: s.every_days, memo: s.memo, nextAt: s.next_at, lastAt: s.last_at, fails: s.fails });
export async function standingCron(env, sql) {
  const due = await sql`SELECT * FROM bank_standing WHERE active AND next_at <= now() ORDER BY next_at LIMIT 50`;
  for (const s of due) {
    const [claim] = await sql`UPDATE bank_standing SET next_at = next_at + make_interval(days => every_days) WHERE id = ${Number(s.id)} AND active AND next_at <= now() RETURNING id`;
    if (!claim) continue;
    const from = (await playerAccounts(sql, s.xuid)).checking.id;
    let to;
    if (s.to_company) {
      const [co] = await sql`SELECT id, name, status FROM companies WHERE id = ${Number(s.to_company)}`;
      if (!co || co.status !== "active") { await sql`UPDATE bank_standing SET active = false WHERE id = ${Number(s.id)}`; continue; }
      if (!(await companyBank(sql, Number(co.id))).banked) { await sql`UPDATE bank_standing SET fails = fails + 1 WHERE id = ${Number(s.id)}`; continue; }   // no bank: it can't take the money
      to = (await companyAccount(sql, Number(co.id), co.name)).id;
    } else to = (await playerAccounts(sql, s.to_xuid)).checking.id;
    const memo = s.memo ? `: ${s.memo}` : "";
    const [payer] = await sql`SELECT gamertag FROM players WHERE xuid = ${s.xuid}`;
    const ok = await transfer(sql, from, to, num(s.cents), { kindOut: "standing order", kindIn: "received", memoOut: `Standing order to ${s.to_name}${memo}`, memoIn: `From ${payer?.gamertag || "a player"} (standing order)${memo}` });
    if (ok !== null) {
      await sql`UPDATE bank_standing SET fails = 0, last_at = now() WHERE id = ${Number(s.id)}`;
      if (s.to_xuid) await tell(env, sql, s.to_xuid, "Money received", `${payer?.gamertag || "A player"} paid you ${dollars(num(s.cents))} (standing order)${memo}.`);
    } else {
      const [f] = await sql`UPDATE bank_standing SET fails = fails + 1, active = (fails + 1 < ${STANDING_FAILS}::int) WHERE id = ${Number(s.id)} RETURNING fails, active`;
      await tell(env, sql, s.xuid, f?.active ? "Standing order missed" : "Standing order stopped",
        f?.active ? `Your checking didn't have ${dollars(num(s.cents))} for ${s.to_name}. It tries again next time.` : `${STANDING_FAILS} payments to ${s.to_name} in a row couldn't be made, so the standing order stopped.`);
    }
  }
}

// ---------- loans and savings at a bank ----------
// The rate and the account a personal loan comes from: the player's bank lends from its own account.
export async function lender(sql, xuid, band) {
  const bank = await bankOf(sql, xuid);
  if (!bank) return { bank: null, rateBp: band.rateBp, available: Infinity };
  const acct = await companyAccount(sql, bank.id, bank.name);
  // the bank's own rules: lending can be paused, a reserve stays in the account, and one loan can be capped
  const st = bank.settings;
  let available = st.lendingOn === false ? 0 : Math.max(0, num(acct.balance_cents) - (st.reserve || 0));
  if (st.maxLoan > 0) available = Math.min(available, st.maxLoan);
  return { bank, account: acct, rateBp: Math.round((band.rateBp * st.loanRatePct) / 100), available, paused: st.lendingOn === false };
}
// Savings interest for customers of a bank comes from that bank's account (Galaxy Bank's from the server).
export async function bankSavingsCron(sql) {
  const rows = await sql`SELECT a.id, a.bank_id, c.name, c.inst_settings FROM bank_accounts a JOIN companies c ON c.id = a.bank_id AND c.status = 'active' AND c.institution = 'bank'
                          WHERE a.kind = 'savings' AND a.balance_cents > 0 AND (a.interest_at IS NULL OR a.interest_at < now() - interval '1 day') LIMIT 200`;
  const { savingsDaily } = await import("../../public/js/bank-math.js");
  for (const a of rows) {
    const [claim] = await sql`UPDATE bank_accounts SET interest_at = now() WHERE id = ${Number(a.id)} AND (interest_at IS NULL OR interest_at < now() - interval '1 day') RETURNING balance_cents`;
    if (!claim) continue;
    const bp = instSettings({ institution: "bank", inst_settings: a.inst_settings }).savingsBp;
    const i = savingsDaily(num(claim.balance_cents), bp);
    if (i <= 0) continue;
    const bankAcct = await companyAccount(sql, Number(a.bank_id), a.name);
    await transfer(sql, bankAcct.id, Number(a.id), i, { kindOut: "interest paid", kindIn: "interest", memoOut: "Savings interest to a customer", memoIn: `Savings interest from ${a.name}` });
  }
}

export const routes = [
  ["GET", "/api/bank/institutions", listInstitutions],
  ["GET", "/api/bank/institutions/overview", instOverview],
  ["GET", "/api/bank/institutions/:id/manage", instManage],
  ["POST", "/api/bank/institutions", foundInstitution],
  ["POST", "/api/bank/institutions/:id/settings", instSettingsSave],
  ["POST", "/api/bank/institutions/:id/transfer", instTransfer],
  ["POST", "/api/bank/institutions/:id/products", saveProduct],
  ["POST", "/api/bank/institutions/:id/products/:pid/delete", deleteProduct],
  ["POST", "/api/bank/institutions/:id/products/bulk", bulkProducts],
  ["POST", "/api/bank/institutions/:id/invites", inviteCard],
  ["POST", "/api/bank/primary", setPrimary],
  ["POST", "/api/bank/switch", switchBank],
  ["POST", "/api/bank/card", cardAction],
  ["POST", "/api/bank/card/request", requestCard],
  ["GET", "/api/bank/card/requests", myRequests],
  ["POST", "/api/bank/card/requests/:id/message", replyRequest],
  ["POST", "/api/bank/institutions/:id/requests", answerRequest],
  ["POST", "/api/bank/card/pay", cardPay],
  ["POST", "/api/bank/standing", addStanding],
  ["POST", "/api/bank/standing/:id/cancel", cancelStanding],
  ["POST", "/api/plugin/bank/places", pluginPlaces],
];
export { MAX_AMOUNT };
