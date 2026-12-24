// Galaxy Bank (the #Bank channel, /bank in game).
//   * Accounts: every linked player has a checking and a savings account; every active company has a company account.
//     Money comes in from the player's in-game balance (the game server takes it first, `debit`) and goes back out
//     through the rewards queue (game_rewards, delivered even when the server is offline). Between bank accounts it moves
//     instantly, with no game server needed.
//   * The Galaxy Card: spends the checking balance first, then a credit line set by the credit score. It works in game
//     (shops, shop chests, Cash Registers): the plugin keeps each online player's spending power and sends the charges
//     here. A statement every week, autopay from checking on the due date, interest and a late fee when it isn't paid.
//   * Loans: personal loans into checking (daily payments taken from checking, then savings) and business loans into a
//     company account (20% of every sale goes to the loan, and the daily payment is taken from the company account).
//   * Credit score (300-850) from account age, payment history, card use and property tax.
//   * Property tax: a weekly bill for the part of each plot bigger than the free area (from the live map's plot list).
//   * Profit sharing: a company can pay a share of its weekly income to its shareholders' checking accounts.
// Money rules: every balance change is ONE statement that moves the money AND writes the history line, guarded so a
// balance can never go below zero, and plugin deposits and card charges carry a reference so a retry never counts twice.
import { notSole, requireId } from "../lib/entity.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, debit, dollars } from "./stocks.js";
import { sendRewards } from "./rewards.js";
import { notify } from "./notify.js";
import { voiceStub } from "./voice.js";
import { gamePlace } from "./bizgame.js";
import {
  cardsOf, shapeCard, spendOf, cardCron, applyCharge, cashRule, atmFee, lender, bankOf, government, bankSavingsCron, standingCron, shapeStanding, instSettings,
} from "./banks.js";
import {
  creditScore, band, BANDS, EVENT_POINTS, EVENT_NAMES, LOAN_TERMS, BIZ_LOAN_TERMS, LOAN_MIN, MAX_PERSONAL_LOANS, loanQuote, bizLoanMax,
  dueByNow, LATE_FEE_BP, DEFAULT_AFTER_DAYS, BIZ_SALES_SHARE_BP, CARD_STATEMENT_DAYS, CARD_GRACE_DAYS, CARD_INTEREST_BP, CARD_LATE_FEE,
  mortgageDueByNow, MORTGAGE_DOWN_BP, MORTGAGE_LIMIT_X, MORTGAGE_WEEKS, MORTGAGE_MIN, MORTGAGE_MAX_OPEN, savingsDaily, SAVINGS_WEEKLY_BP, DEPOSIT_BASE, depositForPriority, TAX_DEFAULTS, plotTax, plotArea, TAX_DUE_DAYS, PROFIT_SHARE_MAX_BP,
} from "../../public/js/bank-math.js";
import { salesTax } from "../../public/js/gov-math.js";

const DAY = 864e5;
export const num = (v) => Number(v || 0);
export const MAX_AMOUNT = 1_000_000_000;      // $10,000,000 in one move
export const amountOf = (v, label = "Amount", min = 1) => {
  const c = Math.round(Number(v));
  if (!(c >= min && c <= MAX_AMOUNT)) throw new HttpError(400, `${label} must be between ${dollars(min)} and ${dollars(MAX_AMOUNT)}.`);
  return c;
};

// ---------- settings (Control Panel > Economy > Bank) ----------
// cashAtAtm: once there is at least one ATM or bank branch in the world, cash goes in and out of the bank only there.
export const DEFAULT_SETTINGS = { taxOn: TAX_DEFAULTS.on, taxFreeArea: TAX_DEFAULTS.freeArea, taxRate: TAX_DEFAULTS.ratePerBlock, savingsBp: SAVINGS_WEEKLY_BP, loansOn: true, cardsOn: true, cashAtAtm: true };
// How much this player can deposit at a time, and the rank that gives it.
export async function depositLimit(sql, xuid, cfg) {
  const over = cfg.depositLimits || {};
  const [ranks, plans, planPri] = await Promise.all([
    sql`SELECT r.id, r.name, r.priority FROM player_ranks pr JOIN ranks r ON r.id = pr.rank_id WHERE pr.xuid = ${xuid}`,
    sql`SELECT plan FROM subscriptions WHERE xuid = ${xuid} AND plan IN ('plus', 'pro') AND (expires_at IS NULL OR expires_at > now())`,
    sql`SELECT value FROM economy_config WHERE key = 'plan_priority'`,
  ]);
  const pri = { pro: 50, plus: 60, ...(planPri[0]?.value || {}) };
  let best = { cents: over.base > 0 ? Number(over.base) : DEPOSIT_BASE, by: "" };
  const consider = (cents, by) => { if (cents > best.cents) best = { cents, by }; };
  for (const r of ranks) consider(over[`rank:${r.id}`] > 0 ? Number(over[`rank:${r.id}`]) : depositForPriority(r.priority ?? 100), r.name);
  for (const p of plans) consider(over[p.plan] > 0 ? Number(over[p.plan]) : depositForPriority(pri[p.plan]), p.plan === "pro" ? "Galaxy Pro+" : "Galaxy+");
  return { cents: Math.min(MAX_AMOUNT, best.cents), by: best.by };
}
export async function settings(sql) {
  const [r] = await sql`SELECT value FROM economy_config WHERE key = 'bank'`;
  return { ...DEFAULT_SETTINGS, ...(r?.value && typeof r.value === "object" ? r.value : {}) };
}

// ---------- accounts ----------
const accountNumber = () => `GB-${String(Math.floor(1000 + Math.random() * 9000))}-${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
const last4 = () => String(Math.floor(Math.random() * 10_000)).padStart(4, "0");

async function insertAccount(sql, { xuid = null, companyId = null, kind, name }) {
  for (let i = 0; i < 3; i++) {
    try {
      if (kind === "company") {
        await sql`INSERT INTO bank_accounts (xuid, company_id, kind, name, number) VALUES (NULL, ${companyId}::bigint, 'company', ${name}::text, ${accountNumber()}::text)
                  ON CONFLICT (company_id) WHERE kind = 'company' DO NOTHING`;
      } else {
        await sql`INSERT INTO bank_accounts (xuid, kind, name, number) VALUES (${xuid}::text, ${kind}::text, ${name}::text, ${accountNumber()}::text)
                  ON CONFLICT (xuid, kind) WHERE kind <> 'company' DO NOTHING`;
      }
      return;
    } catch (e) {
      if (!/bank_accounts_number_key|duplicate key/.test(String(e.message)) || i === 2) throw e;
    }
  }
}
// A player's checking and savings (opened the first time they're needed).
export async function playerAccounts(sql, xuid) {
  let rows = await sql`SELECT * FROM bank_accounts WHERE xuid = ${xuid} AND kind IN ('checking', 'savings')`;
  if (rows.length < 2) {
    await insertAccount(sql, { xuid, kind: "checking", name: "Checking" });
    await insertAccount(sql, { xuid, kind: "savings", name: "Savings" });
    const { primaryBank } = await settings(sql);   // new accounts open at the server's main bank
    if (primaryBank) await sql`UPDATE bank_accounts SET bank_id = ${Number(primaryBank)}::bigint WHERE xuid = ${xuid} AND kind IN ('checking', 'savings') AND bank_id IS NULL`;
    rows = await sql`SELECT * FROM bank_accounts WHERE xuid = ${xuid} AND kind IN ('checking', 'savings')`;
  }
  return { checking: rows.find((r) => r.kind === "checking"), savings: rows.find((r) => r.kind === "savings") };
}
export async function companyAccount(sql, companyId, name = "") {
  let [a] = await sql`SELECT * FROM bank_accounts WHERE company_id = ${companyId} AND kind = 'company'`;
  if (!a) {
    await insertAccount(sql, { companyId, kind: "company", name });
    [a] = await sql`SELECT * FROM bank_accounts WHERE company_id = ${companyId} AND kind = 'company'`;
  }
  return a;
}

// A business can only take money in (sales, invoices, payments) once its account is at a bank. Banks, card
// networks and the government are banks themselves, so they always can.
export async function companyBank(sql, companyId) {
  const [r] = await sql`SELECT c.id, c.name, c.institution, a.bank_id, b.name AS bank_name, b.status AS bank_status
                          FROM companies c LEFT JOIN bank_accounts a ON a.company_id = c.id AND a.kind = 'company' LEFT JOIN companies b ON b.id = a.bank_id
                         WHERE c.id = ${Math.floor(Number(companyId) || 0)}::bigint`;
  if (!r) return { banked: false, bank: null };
  if (r.institution) return { banked: true, bank: null, institution: true };
  const ok = Boolean(r.bank_id) && r.bank_status === "active";
  return { banked: ok, bank: ok ? { id: Number(r.bank_id), name: r.bank_name } : null };
}
export async function assertBanked(sql, companyId, name = "That business") {
  if (!(await companyBank(sql, companyId)).banked) throw new HttpError(409, `${name} doesn't have a bank account, so it can't take money yet. Its Founder can open one in #Bank > Business.`);
}
// Businesses without a bank, or with an overdue filing (the game server stops their registers and shop chests from selling).
export async function unbankedCompanies(sql) {
  return (await sql`SELECT c.id FROM companies c LEFT JOIN bank_accounts a ON a.company_id = c.id AND a.kind = 'company' LEFT JOIN companies b ON b.id = a.bank_id
                     WHERE c.status = 'active' AND c.institution IS NULL AND (c.sales_stopped_at IS NOT NULL OR a.bank_id IS NULL OR b.status IS DISTINCT FROM 'active')`).map((r) => Number(r.id));
}

// Adds money to an account (and writes its history line). With a ref, the same ref never counts twice: returns null then.
export async function credit(sql, accountId, cents, kind, memo, ref = null) {
  if (!(cents > 0)) return null;
  const [r] = await sql`
    WITH a AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${cents}::bigint
                WHERE id = ${accountId}::bigint AND (${ref}::text IS NULL OR NOT EXISTS (SELECT 1 FROM bank_tx WHERE account_id = ${accountId}::bigint AND ref = ${ref}::text))
                RETURNING id, balance_cents)
    INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo, ref) SELECT id, ${cents}::bigint, balance_cents, ${kind}::text, ${String(memo).slice(0, 140)}::text, ${ref}::text FROM a
    RETURNING balance_after`;
  return r ? num(r.balance_after) : null;
}
// Takes money from an account if it has enough. Returns the new balance, or null when it doesn't have enough.
export async function take(sql, accountId, cents, kind, memo) {
  const [r] = await sql`
    WITH a AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${cents}::bigint WHERE id = ${accountId}::bigint AND balance_cents >= ${cents}::bigint RETURNING id, balance_cents)
    INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${-cents}::bigint, balance_cents, ${kind}::text, ${String(memo).slice(0, 140)}::text FROM a
    RETURNING balance_after`;
  return r ? num(r.balance_after) : null;
}
// Takes up to `cents` (whatever the account has). Returns how much it took.
async function takeUpTo(sql, accountId, cents, kind, memo) {
  if (!(cents > 0)) return 0;
  const [r] = await sql`
    WITH cur AS (SELECT id, LEAST(balance_cents, ${cents}::bigint) AS amt FROM bank_accounts WHERE id = ${accountId}::bigint FOR UPDATE),
    a AS (UPDATE bank_accounts b SET balance_cents = b.balance_cents - cur.amt FROM cur WHERE b.id = cur.id AND cur.amt > 0 RETURNING b.id, b.balance_cents, cur.amt),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, -amt, balance_cents, ${kind}::text, ${String(memo).slice(0, 140)}::text FROM a RETURNING 1)
    SELECT COALESCE((SELECT amt FROM a), 0)::bigint AS took`;
  return num(r?.took);
}
// Moves money between two bank accounts in one statement (both lines of history, or nothing).
export async function transfer(sql, fromId, toId, cents, { kindOut = "transfer", kindIn = "transfer", memoOut = "", memoIn = "" } = {}) {
  if (Number(fromId) === Number(toId)) throw new HttpError(400, "That's the same account.");
  const [r] = await sql`
    WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${cents}::bigint WHERE id = ${fromId}::bigint AND balance_cents >= ${cents}::bigint RETURNING id, balance_cents),
    c AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${cents}::bigint WHERE id = ${toId}::bigint AND EXISTS (SELECT 1 FROM d) RETURNING id, balance_cents),
    t1 AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${-cents}::bigint, balance_cents, ${kindOut}::text, ${String(memoOut).slice(0, 140)}::text FROM d RETURNING 1),
    t2 AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${cents}::bigint, balance_cents, ${kindIn}::text, ${String(memoIn).slice(0, 140)}::text FROM c RETURNING 1)
    SELECT (SELECT count(*) FROM d)::int AS moved, (SELECT balance_cents FROM d) AS remaining`;
  return r?.moved ? num(r.remaining) : null;
}
// Pays an account out to its owner's in-game balance (rewards queue), in one statement.
async function payOut(env, sql, accountId, xuid, name, cents, memo, reason) {
  const [r] = await sql`
    WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${cents}::bigint WHERE id = ${accountId}::bigint AND balance_cents >= ${cents}::bigint RETURNING id, balance_cents),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${-cents}::bigint, balance_cents, 'withdraw', ${memo}::text FROM d RETURNING 1),
    g AS (INSERT INTO game_rewards (xuid, name, cents, reason) SELECT ${xuid}::text, ${String(name).slice(0, 32)}::text, ${cents}::bigint, ${reason.slice(0, 120)}::text FROM d RETURNING 1)
    SELECT (SELECT count(*) FROM d)::int AS moved, (SELECT balance_cents FROM d) AS remaining`;
  if (!r?.moved) return null;
  await sendRewards(env, sql).catch(() => {});
  return num(r.remaining);
}

// ---------- people ----------
async function userIdsOf(sql, xuids) {
  const list = [...new Set(xuids.filter(Boolean).map(String))];
  if (!list.length) return [];
  return (await sql`SELECT u.id FROM players p JOIN users u ON u.mc_uuid = p.uuid WHERE p.xuid = ANY(${list}::text[]) AND NOT u.banned`).map((r) => Number(r.id));
}
export async function tell(env, sql, xuids, title, body, tag = "bank", url = "/community#bank") {
  try {
    const ids = await userIdsOf(sql, Array.isArray(xuids) ? xuids : [xuids]);
    if (ids.length) await notify(env, ids, "bank", { title, body, url, tag });
  } catch (e) { console.error("bank notify failed", e); }
}
async function nameOf(sql, xuid) {
  const [p] = await sql`SELECT gamertag FROM players WHERE xuid = ${xuid}`;
  return p?.gamertag || "Player";
}
export async function addEvent(sql, xuid, kind, memo = "") {
  await sql`INSERT INTO bank_credit_events (xuid, kind, points, memo) VALUES (${xuid}::text, ${kind}::text, ${EVENT_POINTS[kind] || 0}::int, ${String(memo).slice(0, 140)}::text)`;
}

export async function scoreOf(sql, xuid) {
  const [[acc], events, [card], [tax], [act]] = await Promise.all([
    sql`SELECT min(created_at) AS opened, COALESCE(sum(balance_cents) FILTER (WHERE kind = 'savings'), 0)::bigint AS savings FROM bank_accounts WHERE xuid = ${xuid} AND kind <> 'company'`,
    sql`SELECT kind, points, memo, created_at FROM bank_credit_events WHERE xuid = ${xuid} AND created_at > now() - interval '365 days' ORDER BY id DESC LIMIT 200`,
    sql`SELECT COALESCE(sum(limit_cents) FILTER (WHERE kind IN ('combo', 'credit', 'charge')), 0)::bigint AS limit_cents, COALESCE(sum(owed_cents), 0)::bigint AS owed_cents FROM bank_cards WHERE xuid = ${xuid} AND closed_at IS NULL`,
    sql`SELECT count(*)::int AS n FROM bank_tax_bills WHERE xuid = ${xuid} AND status = 'overdue'`,
    sql`SELECT count(DISTINCT date_trunc('day', t.created_at))::int AS days FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
         WHERE a.xuid = ${xuid} AND a.kind IN ('checking', 'savings') AND t.created_at > now() - interval '30 days' AND t.kind NOT IN ('interest', 'property tax', 'card fee')`,
  ]);
  const now = Date.now();
  const s = creditScore({
    ageDays: acc?.opened ? (now - new Date(acc.opened).getTime()) / DAY : 0,
    events: events.map((e) => ({ kind: e.kind, points: e.points, daysAgo: (now - new Date(e.created_at).getTime()) / DAY })),
    cardOwed: num(card?.owed_cents), cardLimit: num(card?.limit_cents), taxOverdue: tax?.n || 0, savings: num(acc?.savings), activeDays: act?.days || 0,
  });
  return { ...s, history: events.slice(0, 12).map((e) => ({ kind: e.kind, label: EVENT_NAMES[e.kind] || e.kind, points: e.points, memo: e.memo, at: e.created_at })) };
}

// The companies a player runs (Founder or Co-Founder).
async function myCompanies(sql, xuid) {
  return sql`
    SELECT c.id, c.name, c.ticker, c.owner_xuid, c.owner_name, c.profit_share_bp, c.profit_shared_at, c.institution, (c.owner_xuid = ${xuid}::text) AS founder FROM companies c
     WHERE c.status = 'active' AND (c.owner_xuid = ${xuid}::text OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid}::text AND m.role = 'cofounder'))
     ORDER BY c.name`;
}
export async function runsCompany(sql, who, id, founderOnly = false) {
  const [c] = await sql`SELECT * FROM companies WHERE id = ${Math.floor(Number(id) || 0)}::bigint AND status = 'active'`;
  if (!c) throw new HttpError(404, "That company isn't active.");
  const founder = c.owner_xuid === who.xuid;
  if (!founder) {
    const [m] = await sql`SELECT 1 AS x FROM company_members WHERE company_id = ${Number(c.id)} AND xuid = ${who.xuid} AND role = 'cofounder'`;
    if (!m) throw new HttpError(403, "You don't run that company.");
    if (founderOnly) throw new HttpError(403, "Only the Founder can do that.");
  }
  if (c.frozen_at) throw new HttpError(423, "That company is frozen by staff.");
  return { ...c, id: Number(c.id), founder };
}

export async function start(request, env, write = "") {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (write) await rateLimit(env, "POLL_LIMITER", `bank:${write}:${who.user.id}`);
  return { sql, who };
}

const shapeAccount = (a) => a && { id: Number(a.id), kind: a.kind, name: a.name, number: a.number, balance: num(a.balance_cents), opened: a.created_at };
const shapeTx = (t) => ({ id: Number(t.id), account: Number(t.account_id), cents: num(t.cents), balance: num(t.balance_after), kind: t.kind, memo: t.memo, at: t.created_at });
// When the next weekly mortgage payment is taken (null once the last week is past).
function mortgageNextDue(created, weeks) {
  const t0 = new Date(created).getTime(), w = Math.floor((Date.now() - t0) / (7 * DAY)) + 1;
  return w > weeks ? null : new Date(t0 + w * 7 * DAY).toISOString();
}
function shapeLoan(l) {
  const owed = Math.max(0, num(l.total_cents) + num(l.fees_cents) - num(l.paid_cents));
  const ageDays = (Date.now() - new Date(l.created_at).getTime()) / DAY;
  const mortgage = l.kind === "mortgage", weeks = l.term_days / 7;
  const expected = mortgage ? mortgageDueByNow(num(l.total_cents), weeks, ageDays) : dueByNow(num(l.total_cents), l.term_days, ageDays);
  return {
    ...(mortgage ? { plot: l.plot_id, plotLabel: l.plot_label, price: num(l.price_cents), down: num(l.down_cents), weeks, weekly: Math.ceil(num(l.total_cents) / weeks),
      foreclosed: Boolean(l.foreclosed_at), nextDue: mortgageNextDue(l.created_at, weeks) } : {}),
    id: Number(l.id), kind: l.kind, company: l.company_id ? Number(l.company_id) : null, principal: num(l.principal_cents), interest: num(l.interest_cents),
    total: num(l.total_cents), fees: num(l.fees_cents), paid: num(l.paid_cents), owed, days: l.term_days, rateBp: l.rate_bp, missed: l.missed, status: l.status,
    daily: Math.ceil(num(l.total_cents) / l.term_days), behind: Math.max(0, expected - num(l.paid_cents)),
    endsAt: new Date(new Date(l.created_at).getTime() + l.term_days * DAY).toISOString(), at: l.created_at, closedAt: l.closed_at,
  };
}
// ---------- the overview ----------
// GET /api/bank
export async function overview(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const cfg = await settings(sql);
  const place = gamePlace.get(request) || null;
  const [[{ places }]] = await Promise.all([sql`SELECT count(*)::int AS places FROM bank_places`]);
  const cashHere = Boolean(place) || cfg.cashAtAtm === false || !places;
  const base = { ok: true, linked: Boolean(who.xuid), name: who.name, wallet: who.balance, place,
    settings: { taxOn: cfg.taxOn, taxFreeArea: cfg.taxFreeArea, taxRate: cfg.taxRate, savingsBp: cfg.savingsBp, loansOn: cfg.loansOn, cardsOn: cfg.cardsOn, cashHere, atms: places } };
  if (!who.xuid) return json(base);
  const dl = await depositLimit(sql, who.xuid, cfg);
  base.settings.depositMax = dl.cents;
  base.settings.depositBy = dl.by;
  const { checking, savings } = await playerAccounts(sql, who.xuid);
  const [score, cards, loans, taxes, companies, tx, cardTx, [taxStart], standing, bank] = await Promise.all([
    scoreOf(sql, who.xuid),
    cardsOf(sql, who.xuid),
    sql`SELECT * FROM bank_loans WHERE xuid = ${who.xuid} AND (status <> 'paid' OR closed_at > now() - interval '14 days') ORDER BY id DESC LIMIT 20`,
    sql`SELECT * FROM bank_tax_bills WHERE xuid = ${who.xuid} ORDER BY week DESC LIMIT 8`,
    myCompanies(sql, who.xuid),
    sql`SELECT * FROM bank_tx WHERE account_id IN (${Number(checking.id)}::bigint, ${Number(savings.id)}::bigint) ORDER BY id DESC LIMIT 40`,
    sql`SELECT t.kind, t.cents, t.from_checking, t.on_credit, t.merchant, t.created_at, t.card_id, c.last4, c.label FROM bank_card_tx t LEFT JOIN bank_cards c ON c.id = t.card_id
         WHERE t.xuid = ${who.xuid} ORDER BY t.id DESC LIMIT 30`,
    sql`SELECT value FROM economy_config WHERE key = 'bank_tax_start'`,
    sql`SELECT * FROM bank_standing WHERE xuid = ${who.xuid} AND active ORDER BY id`,
    bankOf(sql, who.xuid),
  ]);
  const b = score.band;
  const lend = await lender(sql, who.xuid, b);
  const coAccounts = companies.length ? await sql`SELECT company_id, balance_cents, number FROM bank_accounts WHERE kind = 'company' AND company_id = ANY(${companies.map((c) => Number(c.id))}::bigint[])` : [];
  const plots = await myPlots(env, who.xuid).catch(() => []);
  const shaped = cards.map((c) => shapeCard(c, num(checking.balance_cents)));
  return json({
    ...base,
    bank: bank ? { id: bank.id, name: bank.name, ticker: bank.ticker, color: bank.settings.color, slogan: bank.settings.slogan, savingsBp: bank.settings.savingsBp, atmFee: bank.settings.atmFee }
      : { id: null, name: "Bank", ticker: null, color: "#2457eb", slogan: "", savingsBp: cfg.savingsBp, atmFee: 0 },
    accounts: { checking: shapeAccount(checking), savings: shapeAccount(savings) },
    score: { score: score.score, band: b.name, parts: score.parts, history: score.history, bands: BANDS.map((x) => ({ min: x.min, name: x.name })) },
    offers: { loan: cfg.loansOn ? Math.min(b.loan, lend.available) : 0, bandLoan: b.loan, rateBp: lend.rateBp, terms: LOAN_TERMS, min: LOAN_MIN, card: b.card, maxLoans: MAX_PERSONAL_LOANS, lender: lend.bank ? lend.bank.name : "the bank", lenderPaused: Boolean(lend.paused),
      mortgage: { downBp: MORTGAGE_DOWN_BP[b.name] ?? null, limit: b.loan * MORTGAGE_LIMIT_X, weeks: MORTGAGE_WEEKS, min: MORTGAGE_MIN, maxOpen: MORTGAGE_MAX_OPEN,
        rateBp: lend.rateBp, lender: lend.bank ? lend.bank.name : "Galaxy Bank",
        owed: loans.filter((l) => l.kind === "mortgage" && l.status !== "paid").reduce((n, l) => n + Math.max(0, num(l.total_cents) + num(l.fees_cents) - num(l.paid_cents)), 0) } },
    cards: shaped,
    card: shaped[0] || null,
    cardActivity: cardTx.map((t) => ({ kind: t.kind, cents: num(t.cents), fromChecking: num(t.from_checking), onCredit: num(t.on_credit), merchant: t.merchant, at: t.created_at, card: t.card_id ? Number(t.card_id) : null, last4: t.last4, label: t.label })),
    standing: standing.map(shapeStanding),
    loans: loans.map(shapeLoan),
    taxes: {
      bills: taxes.map((t) => ({ id: Number(t.id), week: t.week, area: t.area, plots: t.plots, cents: num(t.cents), paid: num(t.paid_cents), status: t.status, dueAt: t.due_at })),
      plots: plots.map((p) => ({ id: p.id, label: p.label || p.kind, area: plotArea(p), tax: plotTax(plotArea(p), { freeArea: cfg.taxFreeArea, ratePerBlock: cfg.taxRate }) })),
      startsAt: taxStart?.value || null,
    },
    // (the government's and its agencies' money is in the Government app)
    companies: companies.filter((c) => !["government", "agency"].includes(c.institution)).map((c) => {
      const a = coAccounts.find((x) => Number(x.company_id) === Number(c.id));
      return { id: Number(c.id), name: c.name, ticker: c.ticker, founder: Boolean(c.founder), institution: c.institution || null, balance: num(a?.balance_cents), number: a?.number || null };
    }),
    activity: tx.map(shapeTx),
  });
}

// GET /api/bank/activity?account=<id>&before=<tx id>
export async function activity(request, env, ctx, url) {
  const { sql, who } = await start(request, env);
  const id = Math.floor(Number(url.searchParams.get("account")) || 0);
  const before = Math.floor(Number(url.searchParams.get("before")) || 0) || 9e15;
  const [a] = await sql`SELECT * FROM bank_accounts WHERE id = ${id}::bigint`;
  if (!a) throw new HttpError(404, "No such account.");
  if (a.kind === "company") await runsCompany(sql, who, a.company_id);
  else if (a.xuid !== who.xuid) throw new HttpError(404, "No such account.");
  const rows = await sql`SELECT * FROM bank_tx WHERE account_id = ${id}::bigint AND id < ${before}::bigint ORDER BY id DESC LIMIT 50`;
  return json({ ok: true, account: shapeAccount(a), activity: rows.map(shapeTx) });
}

// ---------- deposits, withdrawals, moves, payments to others ----------
const pickOwn = (acc, k) => {
  if (k !== "checking" && k !== "savings") throw new HttpError(400, "Pick checking or savings.");
  return acc[k];
};
// POST /api/bank/deposit { amount, to: "checking" | "savings" }: from your in-game balance
export async function deposit(request, env) {
  const { sql, who } = await start(request, env, "dep");
  const body = await readJson(request);
  const cents = amountOf(body.amount);
  const lim = await depositLimit(sql, who.xuid, await settings(sql));
  if (cents > lim.cents) throw new HttpError(400, `You can deposit up to ${dollars(lim.cents)} at a time${lim.by ? ` (${lim.by})` : ""}. Higher ranks can deposit more.`);
  const acc = pickOwn(await playerAccounts(sql, who.xuid), body.to || "checking");
  await cashRule(sql, gamePlace.get(request) || null);
  await debit(env, who.xuid, cents, `Bank deposit to ${acc.name}`);
  try {
    const bal = await credit(sql, acc.id, cents, "deposit", "Deposit from your in-game balance");
    return json({ ok: true, balance: bal, message: `Deposited ${dollars(cents)} into ${acc.name}.` });
  } catch (e) {
    const { queueReward } = await import("./rewards.js");
    await queueReward(sql, { xuid: who.xuid, name: who.name, cents, reason: "Bank: deposit refund" });
    await sendRewards(env, sql).catch(() => {});
    throw e;
  }
}
// POST /api/bank/withdraw { amount, from }: to your in-game balance
export async function withdraw(request, env) {
  const { sql, who } = await start(request, env, "wd");
  const body = await readJson(request);
  const cents = amountOf(body.amount);
  const acc = pickOwn(await playerAccounts(sql, who.xuid), body.from || "checking");
  const place = gamePlace.get(request) || null;
  await cashRule(sql, place);
  // another bank's ATM charges its fee first (to that bank's account)
  const { fee, bank } = await atmFee(sql, place, who.xuid);
  if (fee > 0) {
    if (num(acc.balance_cents) < cents + fee) throw new HttpError(409, `${acc.name} needs ${dollars(cents + fee)}: ${dollars(cents)} plus ${bank.name}'s ${dollars(fee)} ATM fee for other banks' customers.`);
    const bankAcct = await companyAccount(sql, Number(bank.id), bank.name);
    const ok = await transfer(sql, acc.id, bankAcct.id, fee, { kindOut: "atm fee", kindIn: "atm fee", memoOut: `${bank.name} ATM fee`, memoIn: `ATM fee from ${who.name}` });
    if (ok === null) throw new HttpError(409, `${acc.name} doesn't have ${dollars(cents + fee)}.`);
  }
  const left = await payOut(env, sql, acc.id, who.xuid, who.name, cents, place?.kind === "atm" ? "ATM withdrawal" : "Withdrawal to your in-game balance", `Bank: withdrawal from ${acc.name}`);
  if (left === null) {
    if (fee > 0) {   // give the fee back: nothing was paid out
      const bankAcct = await companyAccount(sql, Number(bank.id), bank.name);
      await transfer(sql, bankAcct.id, acc.id, fee, { kindOut: "atm fee", kindIn: "atm fee", memoOut: "ATM fee refund", memoIn: "ATM fee refund" });
    }
    throw new HttpError(409, `${acc.name} doesn't have ${dollars(cents)}.`);
  }
  return json({ ok: true, balance: left, message: `Withdrew ${dollars(cents)}${fee ? ` (${bank.name} ATM fee ${dollars(fee)})` : ""}. It's added to your cash${place ? "" : " (next time you're online if you aren't now)"}.` });
}
// POST /api/bank/move { amount, from, to }: between your own checking and savings
export async function move(request, env) {
  const { sql, who } = await start(request, env, "mv");
  const body = await readJson(request);
  const cents = amountOf(body.amount);
  const acc = await playerAccounts(sql, who.xuid);
  const from = pickOwn(acc, body.from), to = pickOwn(acc, body.to);
  const left = await transfer(sql, from.id, to.id, cents, { memoOut: `To ${to.name}`, memoIn: `From ${from.name}` });
  if (left === null) throw new HttpError(409, `${from.name} doesn't have ${dollars(cents)}.`);
  return json({ ok: true, message: `Moved ${dollars(cents)} to ${to.name}.` });
}
// POST /api/bank/send { amount, to: gamertag or $TICKER, memo }: from your checking to another player or a company
export async function send(request, env) {
  const { sql, who } = await start(request, env, "send");
  const body = await readJson(request);
  const cents = amountOf(body.amount);
  const target = String(body.to || "").trim();
  if (!target) throw new HttpError(400, "Who should get it? Type a gamertag, or a company ticker like $GLXY.");
  const memo = String(body.memo || "").trim() ? await clean(sql, body.memo, 60, "Note") : "";
  const { checking } = await playerAccounts(sql, who.xuid);
  let toId, toName, toXuid = null;
  const tick = /^\$?([A-Za-z]{2,5})$/.exec(target);
  const [co] = tick && target.startsWith("$") ? await sql`SELECT id, name, ticker FROM companies WHERE status = 'active' AND institution IS DISTINCT FROM 'government' AND institution IS DISTINCT FROM 'agency' AND upper(ticker) = upper(${tick[1]})` : [];
  if (co) {
    await assertBanked(sql, Number(co.id), co.name);
    toId = (await companyAccount(sql, Number(co.id), co.name)).id;
    toName = `${co.name} ($${co.ticker})`;
  } else {
    const [p] = await sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${target.replace(/^@/, "")}) LIMIT 1`;
    if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP. For a company, type its ticker with a $, like $GLXY.");
    if (p.xuid === who.xuid) throw new HttpError(400, "That's you. Use Move to go between your own accounts.");
    toId = (await playerAccounts(sql, p.xuid)).checking.id;
    toName = p.gamertag; toXuid = p.xuid;
  }
  const left = await transfer(sql, checking.id, toId, cents, { kindOut: "sent", kindIn: "received", memoOut: `To ${toName}${memo ? `: ${memo}` : ""}`, memoIn: `From ${who.name}${memo ? `: ${memo}` : ""}` });
  if (left === null) throw new HttpError(409, `Your checking doesn't have ${dollars(cents)}.`);
  if (toXuid) await tell(env, sql, toXuid, "Money received", `${who.name} sent you ${dollars(cents)}${memo ? `: ${memo}` : ""}.`);
  return json({ ok: true, message: `Sent ${dollars(cents)} to ${toName}.` });
}

// ---------- loans ----------
// Opens a loan and pays it out: a bank lends from its own account (in one statement, so it can never lend money it
// doesn't have); Galaxy Bank lends new money from the server.
async function openLoan(sql, lend, { kind, xuid, name, company, q, days, to }) {
  const memo = kind === "business" ? "Business loan" : "Personal loan";
  if (lend.bank) {
    const [r] = await sql`
      WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${q.principal}::bigint WHERE id = ${Number(lend.account.id)}::bigint AND balance_cents >= ${q.principal}::bigint RETURNING id, balance_cents),
      l AS (INSERT INTO bank_loans (kind, xuid, name, company_id, principal_cents, interest_cents, total_cents, term_days, rate_bp, checked_at, bank_id)
            SELECT ${kind}::text, ${xuid}::text, ${name}::text, ${company}::bigint, ${q.principal}::bigint, ${q.interest}::bigint, ${q.total}::bigint, ${days}::int, ${q.rateBp}::int, now(), ${lend.bank.id}::bigint FROM d RETURNING id),
      t1 AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT d.id, ${-q.principal}::bigint, d.balance_cents, 'loan out', ${`${memo} to ${name}`}::text || ' #' || l.id FROM d, l RETURNING 1),
      c AS (UPDATE bank_accounts SET balance_cents = balance_cents + ${q.principal}::bigint WHERE id = ${Number(to)}::bigint AND EXISTS (SELECT 1 FROM l) RETURNING id, balance_cents),
      t2 AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT c.id, ${q.principal}::bigint, c.balance_cents, 'loan', ${`${memo} from ${lend.bank.name}`}::text || ' #' || l.id FROM c, l RETURNING 1)
      SELECT (SELECT id FROM l) AS id`;
    if (!r?.id) throw new HttpError(409, `${lend.bank.name} can't lend that much right now (it lends from its own money).`);
    return { id: Number(r.id) };
  }
  const [l] = await sql`INSERT INTO bank_loans (kind, xuid, name, company_id, principal_cents, interest_cents, total_cents, term_days, rate_bp, checked_at)
                         VALUES (${kind}::text, ${xuid}::text, ${name}::text, ${company}::bigint, ${q.principal}::bigint, ${q.interest}::bigint, ${q.total}::bigint, ${days}::int, ${q.rateBp}::int, now()) RETURNING id`;
  await credit(sql, to, q.principal, "loan", `${memo} #${l.id}`);
  return { id: Number(l.id) };
}
// POST /api/bank/loans { amount, days }: a personal loan into checking
export async function takeLoan(request, env) {
  const { sql, who } = await start(request, env, "loan");
  const body = await readJson(request);
  if (!(await settings(sql)).loansOn) throw new HttpError(403, "The bank isn't lending right now.");
  const days = Number(body.days);
  if (!LOAN_TERMS.includes(days)) throw new HttpError(400, `Pick ${LOAN_TERMS.join(", ")} days.`);
  await requireId(sql, who.xuid, "get a loan");
  const { score, band: b } = await scoreOf(sql, who.xuid);
  const principal = amountOf(body.amount, "The loan", LOAN_MIN);
  const [{ n, bad, owed }] = await sql`SELECT count(*) FILTER (WHERE status = 'active')::int AS n, count(*) FILTER (WHERE status = 'defaulted')::int AS bad,
                                             COALESCE(sum(total_cents + fees_cents - paid_cents) FILTER (WHERE status <> 'paid'), 0)::bigint AS owed
                                        FROM bank_loans WHERE xuid = ${who.xuid} AND kind = 'personal'`;
  if (bad) throw new HttpError(403, "You have a loan in default. Pay it off first.");
  if (n >= MAX_PERSONAL_LOANS) throw new HttpError(403, `You can have ${MAX_PERSONAL_LOANS} personal loans at a time. Pay one off first.`);
  if (principal + num(owed) > b.loan) throw new HttpError(400, `With a ${b.name} score (${score}) you can borrow up to ${dollars(b.loan)} in total${num(owed) ? `, and you still owe ${dollars(num(owed))}` : ""}.`);
  const lend = await lender(sql, who.xuid, b);
  const q = loanQuote(principal, days, lend.rateBp);
  const { checking } = await playerAccounts(sql, who.xuid);
  const l = await openLoan(sql, lend, { kind: "personal", xuid: who.xuid, name: who.name, company: null, q, days, to: checking.id });
  return json({ ok: true, message: `${dollars(q.principal)} from ${lend.bank ? lend.bank.name : "the bank"} is in your checking. You'll pay back ${dollars(q.total)}: about ${dollars(q.daily)} a day for ${days} days, taken from your checking automatically.` });
}

// Puts money toward a loan from an account (up to what's owed). Closes the loan when it's paid. Returns how much went in.
export async function payLoan(env, sql, loan, accountId, cents, memo) {
  const owed = Math.max(0, num(loan.total_cents) + num(loan.fees_cents) - num(loan.paid_cents));
  const want = Math.min(owed, cents);
  if (want <= 0) return 0;
  const [r] = await sql`
    WITH cur AS (SELECT id, LEAST(balance_cents, ${want}::bigint) AS amt FROM bank_accounts WHERE id = ${accountId}::bigint FOR UPDATE),
    a AS (UPDATE bank_accounts b SET balance_cents = b.balance_cents - cur.amt FROM cur WHERE b.id = cur.id AND cur.amt > 0 RETURNING b.id, b.balance_cents, cur.amt),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, -amt, balance_cents, 'loan payment', ${memo}::text FROM a RETURNING 1),
    u AS (UPDATE bank_loans SET paid_cents = paid_cents + (SELECT amt FROM a) WHERE id = ${Number(loan.id)}::bigint AND status <> 'paid' AND EXISTS (SELECT 1 FROM a)
           RETURNING id, total_cents + fees_cents - paid_cents AS remaining, missed, status)
    SELECT COALESCE((SELECT amt FROM a), 0)::bigint AS paid, (SELECT remaining FROM u) AS remaining, (SELECT missed FROM u) AS missed, (SELECT status FROM u) AS status`;
  const paid = num(r?.paid);
  if (paid && loan.bank_id) {   // a bank's loan: every repayment goes back into the bank's account
    const [bk] = await sql`SELECT id, name FROM companies WHERE id = ${Number(loan.bank_id)} AND status = 'active'`;
    if (bk) await credit(sql, (await companyAccount(sql, Number(bk.id), bk.name)).id, paid, "loan repaid", `Loan #${loan.id} repayment from ${loan.name || "a customer"}`);
  }
  if (paid && r.remaining !== null && num(r.remaining) <= 0) {
    const [closed] = await sql`UPDATE bank_loans SET status = 'paid', closed_at = now() WHERE id = ${Number(loan.id)} AND status <> 'paid' RETURNING id`;
    if (closed) {
      if (r.status !== "defaulted") await addEvent(sql, loan.xuid, num(r.missed) ? "loan_paid_late" : "loan_paid", `Loan #${loan.id}`);
      await tell(env, sql, loan.xuid, "Loan paid off", `Your ${loan.kind} loan #${loan.id} is fully paid. Nice work.`);
    }
  }
  return paid;
}
async function loanSource(sql, loan) {
  if (loan.kind === "business" && loan.company_id) {
    const [c] = await sql`SELECT status FROM companies WHERE id = ${Number(loan.company_id)}`;
    if (c?.status === "active") return (await companyAccount(sql, Number(loan.company_id))).id;
  }   // a business loan of a company that closed is paid by its Founder
  return (await playerAccounts(sql, loan.xuid)).checking.id;
}
// POST /api/bank/loans/:id/pay { amount }   (empty: pay it all). Personal: from checking. Business: from the company account (Founder or Co-Founder).
export async function loanPay(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "lpay");
  const body = await readJson(request);
  const [loan] = await sql`SELECT * FROM bank_loans WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND status <> 'paid'`;
  if (!loan) throw new HttpError(404, "That loan is already paid, or isn't yours.");
  if (loan.kind === "business") await runsCompany(sql, who, loan.company_id);
  else if (loan.xuid !== who.xuid) throw new HttpError(404, "That loan is already paid, or isn't yours.");
  const owed = num(loan.total_cents) + num(loan.fees_cents) - num(loan.paid_cents);
  const cents = body.amount == null || body.amount === "" ? owed : amountOf(body.amount);
  const paid = await payLoan(env, sql, loan, await loanSource(sql, loan), cents, `Payment on loan #${loan.id}`);
  if (!paid) throw new HttpError(409, loan.kind === "business" ? "The company account is empty." : "Your checking is empty. Deposit money first.");
  return json({ ok: true, message: paid >= owed ? `Loan #${loan.id} is paid off.` : `Paid ${dollars(paid)}. ${dollars(owed - paid)} left on loan #${loan.id}.` });
}

// ---------- company accounts ----------
async function income30(sql, accountId) {
  const [r] = await sql`SELECT COALESCE(sum(cents), 0)::bigint AS n FROM bank_tx WHERE account_id = ${accountId}::bigint AND kind IN ('sale', 'invoice', 'build job') AND cents > 0 AND created_at > now() - interval '30 days'`;
  return num(r.n);
}
// GET /api/bank/company/:id
export async function companyView(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const c = await runsCompany(sql, who, params.id);
  if (["government", "agency"].includes(c.institution)) throw new HttpError(404, "The government's money is in the Government app.");
  const acct = await companyAccount(sql, c.id, c.name);
  const [tx, loans, inc, { score }, holders] = await Promise.all([
    sql`SELECT * FROM bank_tx WHERE account_id = ${Number(acct.id)}::bigint ORDER BY id DESC LIMIT 40`,
    sql`SELECT * FROM bank_loans WHERE company_id = ${c.id} AND kind = 'business' AND (status <> 'paid' OR closed_at > now() - interval '14 days') ORDER BY id DESC`,
    income30(sql, acct.id),
    scoreOf(sql, c.owner_xuid),
    sql`SELECT count(*) FILTER (WHERE xuid <> ${c.owner_xuid})::int AS n FROM stock_holdings WHERE company_id = ${c.id} AND shares > 0`,
  ]);
  const cfg = await settings(sql);
  const lend = await lender(sql, c.owner_xuid, band(score));
  const cb = await companyBank(sql, c.id);
  const banks = (await sql`SELECT id, name, inst_settings FROM companies WHERE institution = 'bank' AND status = 'active' ORDER BY name`).map((b) => ({ id: Number(b.id), name: b.name, color: b.inst_settings?.color || "#2457eb", primary: Number(cfg.primaryBank) === Number(b.id) }));
  return json({
    ok: true, company: { id: c.id, name: c.name, ticker: c.ticker, founder: c.founder, ownerName: c.owner_name, institution: c.institution || null },
    banked: cb.banked, bank: cb.bank, banks,
    account: shapeAccount(acct), income30: inc, activity: tx.map(shapeTx), loans: loans.map(shapeLoan),
    offer: { max: cfg.loansOn ? Math.min(bizLoanMax(score, inc), lend.available) : 0, rateBp: lend.rateBp, lender: lend.bank ? lend.bank.name : "the bank", terms: BIZ_LOAN_TERMS, min: LOAN_MIN, salesShareBp: BIZ_SALES_SHARE_BP, founderScore: score },
    profitShare: { pct: num(c.profit_share_bp) / 100, maxPct: PROFIT_SHARE_MAX_BP / 100, lastAt: c.profit_shared_at, shareholders: holders[0]?.n || 0 },
  });
}
// POST /api/bank/company/:id/bank { bank }: the bank that holds the business's account (Founder only). Money and
// account number stay the same. Without one, the business can't take money in.
export async function companySetBank(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "cobank");
  const body = await readJson(request);
  const c = await runsCompany(sql, who, params.id, true);
  if (c.institution) throw new HttpError(400, "Banks, card networks and the government are their own bank.");
  const [b] = await sql`SELECT id, name, owner_xuid FROM companies WHERE id = ${Math.floor(Number(body.bank) || 0)}::bigint AND institution = 'bank' AND status = 'active'`;
  if (!b) throw new HttpError(404, "Pick one of the banks.");
  const acct = await companyAccount(sql, c.id, c.name);
  if (Number(acct.bank_id) === Number(b.id)) return json({ ok: true, message: `${c.name} already banks with ${b.name}.` });
  await sql`UPDATE bank_accounts SET bank_id = ${Number(b.id)}::bigint WHERE id = ${Number(acct.id)}::bigint`;
  await logCo(sql, Number(c.id), who.name, "bank", `Business account now at ${b.name}`).catch(() => {});
  if (b.owner_xuid !== who.xuid) await tell(env, sql, [b.owner_xuid], "New business customer", `${c.name} ($${c.ticker}) opened its business account at ${b.name}.`).catch(() => {});
  return json({ ok: true, message: `${c.name}'s business account is now at ${b.name}. It can take payments.` });
}
// POST /api/bank/company/:id/move { amount, direction: "in" | "out" }
//   in:  from your checking into the company account (Founder or Co-Founder)
//   out: from the company account to the Founder's checking (Founder only)
export async function companyMove(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "comv");
  const body = await readJson(request);
  const cents = amountOf(body.amount);
  const out = body.direction === "out";
  const c = await runsCompany(sql, who, params.id, out);
  if (out && c.institution === "agency") throw new HttpError(403, "An agency's money belongs to the government. Return it there from the Government app.");
  if (!out) await assertBanked(sql, c.id, c.name);
  const acct = await companyAccount(sql, c.id, c.name);
  const { checking } = await playerAccounts(sql, who.xuid);
  const left = out
    ? await transfer(sql, acct.id, checking.id, cents, { kindOut: "owner draw", kindIn: "received", memoOut: `To ${who.name}'s checking`, memoIn: `From ${c.name}` })
    : await transfer(sql, checking.id, acct.id, cents, { kindOut: "sent", kindIn: "deposit", memoOut: `To ${c.name}`, memoIn: `From ${who.name}` });
  if (left === null) throw new HttpError(409, out ? `The company account doesn't have ${dollars(cents)}.` : `Your checking doesn't have ${dollars(cents)}.`);
  await logCo(sql, c.id, who.name, out ? "bank withdrawal" : "bank deposit", dollars(cents));
  return json({ ok: true, message: out ? `Moved ${dollars(cents)} to your checking.` : `Added ${dollars(cents)} to ${c.name}'s account.` });
}
async function logCo(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`.catch(() => {});
}
// POST /api/bank/company/:id/loan { amount, days }   (Founder): a business loan into the company account
export async function companyLoan(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "bloan");
  const body = await readJson(request);
  if (!(await settings(sql)).loansOn) throw new HttpError(403, "The bank isn't lending right now.");
  const c = await runsCompany(sql, who, params.id, true);
  await requireId(sql, who.xuid, "get a loan");
  const [co] = await sql`SELECT name, entity FROM companies WHERE id = ${c.id}`;
  notSole(co, "get a business loan");
  await assertBanked(sql, c.id, c.name);
  const days = Number(body.days);
  if (!BIZ_LOAN_TERMS.includes(days)) throw new HttpError(400, `Pick ${BIZ_LOAN_TERMS.join(", ")} days.`);
  const acct = await companyAccount(sql, c.id, c.name);
  const [open] = await sql`SELECT id, status FROM bank_loans WHERE company_id = ${c.id} AND kind = 'business' AND status <> 'paid' LIMIT 1`;
  if (open) throw new HttpError(409, `${c.name} already has a business loan (#${open.id}). Pay it off first.`);
  const [bad] = await sql`SELECT 1 AS x FROM bank_loans WHERE xuid = ${who.xuid} AND status = 'defaulted' LIMIT 1`;
  if (bad) throw new HttpError(403, "You have a loan in default. Pay it off first.");
  const { score, band: b } = await scoreOf(sql, who.xuid);
  const max = bizLoanMax(score, await income30(sql, acct.id));
  const principal = amountOf(body.amount, "The loan", LOAN_MIN);
  if (principal > max) throw new HttpError(400, `${c.name} can borrow up to ${dollars(max)} right now (from your credit score and the company's sales in the last 30 days).`);
  const lend = await lender(sql, who.xuid, b);
  if (lend.bank && lend.bank.id === c.id) throw new HttpError(400, "A bank can't lend to itself.");
  const q = loanQuote(principal, days, lend.rateBp);
  await openLoan(sql, lend, { kind: "business", xuid: who.xuid, name: who.name, company: c.id, q, days, to: acct.id });
  await logCo(sql, c.id, who.name, "business loan", `${dollars(q.principal)} for ${days} days`);
  return json({ ok: true, message: `${dollars(q.principal)} is in ${c.name}'s account. ${BIZ_SALES_SHARE_BP / 100}% of every sale goes to the loan until ${dollars(q.total)} is paid back, and anything behind schedule is taken from the account once a day.` });
}
// POST /api/bank/company/:id/profit-share { pct }   (Founder): share of the weekly income paid to shareholders
export async function setProfitShare(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "pshare");
  const c = await runsCompany(sql, who, params.id, true);
  if (c.institution === "agency") throw new HttpError(400, "A government agency doesn't share profits.");
  const pct = Number((await readJson(request)).pct);
  if (!(pct >= 0 && pct <= PROFIT_SHARE_MAX_BP / 100)) throw new HttpError(400, `Pick 0 to ${PROFIT_SHARE_MAX_BP / 100}%.`);
  const bp = Math.round(pct * 100);
  await sql`UPDATE companies SET profit_share_bp = ${bp}::int, profit_shared_at = COALESCE(profit_shared_at, now()) WHERE id = ${c.id}`;
  await logCo(sql, c.id, who.name, "profit sharing", bp ? `${pct}% of weekly income` : "off");
  return json({ ok: true, message: bp ? `Every week, ${pct}% of ${c.name}'s sales income is shared with its shareholders.` : "Profit sharing is off." });
}

// Income into a company account (a sale in game, an invoice paid on the website). A business loan takes its share first.
export async function companyIncome(env, sql, companyId, cents, kind, memo, ref = null) {
  const [c] = await sql`SELECT id, name FROM companies WHERE id = ${companyId}::bigint AND status = 'active'`;
  if (!c) return false;
  const acct = await companyAccount(sql, Number(c.id), c.name);
  const bal = await credit(sql, acct.id, cents, kind, memo, ref);
  if (bal === null) return true;   // already counted (same ref)
  await afterIncome(env, sql, Number(c.id), acct.id, cents, kind);
  return true;
}
// What happens to money a company just earned, once it's in its account: royalty, sales tax and the share for its loan.
export async function afterIncome(env, sql, companyId, accountId, cents, kind) {
  // a franchise pays its brand the royalty share first (industry.js)
  if (kind === "sale") await takeSalesTax(sql, companyId, cents, accountId).catch((e) => console.error("sales tax failed", e));
  if (kind !== "royalty") await import("./industry.js").then((m) => m.takeRoyalty(sql, companyId, cents, kind, accountId)).catch((e) => console.error("royalty failed", e));
  const [loan] = await sql`SELECT * FROM bank_loans WHERE company_id = ${companyId} AND kind = 'business' AND status <> 'paid' ORDER BY id LIMIT 1`;
  if (loan) await payLoan(env, sql, loan, accountId, Math.floor((cents * BIZ_SALES_SHARE_BP) / 10_000), `${BIZ_SALES_SHARE_BP / 100}% of a sale to loan #${loan.id}`).catch((e) => console.error("loan share failed", e));
}

// The government's sales tax on a sale in game (Government > Taxes; 0% until it's set). Government companies don't pay it.
async function takeSalesTax(sql, companyId, cents, accountId) {
  const { salesTaxRate } = await import("./government.js");
  const { bp, gov } = await salesTaxRate(sql);
  const tax = salesTax(cents, bp);
  if (!(tax > 0)) return;
  const [c] = await sql`SELECT name, institution FROM companies WHERE id = ${companyId}`;
  if (!c || c.institution === "government" || c.institution === "agency") return;
  await transfer(sql, accountId, (await companyAccount(sql, gov.id, gov.name)).id, tax, { kindOut: "sales tax", kindIn: "sales tax", memoOut: `${bp / 100}% sales tax`, memoIn: `Sales tax from ${c.name}` });
}

// ---------- property tax ----------
async function liveMap(env) {
  return voiceStub(env).fetch("https://voice/internal/map").then((r) => r.json());
}
async function myPlots(env, xuid) {
  const live = await liveMap(env);
  return (live.plots || []).filter((p) => p.owner_xuid === xuid && p.kind !== "area");
}
// POST /api/bank/taxes/:id/pay   (from checking, then savings)
export async function taxPay(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "tax");
  const [bill] = await sql`SELECT * FROM bank_tax_bills WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND xuid = ${who.xuid} AND status IN ('due', 'overdue')`;
  if (!bill) throw new HttpError(404, "That bill is already paid.");
  const paid = await collectTax(env, sql, bill);
  if (!paid) throw new HttpError(409, "Your checking and savings are empty. Deposit money first.");
  const left = num(bill.cents) - num(bill.paid_cents) - paid;
  return json({ ok: true, message: left > 0 ? `Paid ${dollars(paid)}. ${dollars(left)} still due.` : "Property tax paid. Thank you." });
}
async function collectTax(env, sql, bill) {
  const { checking, savings } = await playerAccounts(sql, bill.xuid);
  let need = num(bill.cents) - num(bill.paid_cents), paid = 0;
  for (const a of [checking, savings]) {
    if (need <= 0) break;
    const took = await takeUpTo(sql, a.id, need, "property tax", `Property tax, week of ${String(bill.week).slice(0, 10)}`);
    paid += took; need -= took;
  }
  if (paid) {
    const gov = await government(sql);   // property tax goes to the government's account, when there is one
    if (gov) await credit(sql, (await companyAccount(sql, gov.id, gov.name)).id, paid, "property tax", `Property tax from ${bill.name || "a player"}`).catch((e) => console.error("tax to government failed", e));
    await sql`UPDATE bank_tax_bills SET paid_cents = paid_cents + ${paid}::bigint, status = CASE WHEN paid_cents + ${paid}::bigint >= cents THEN 'paid' ELSE status END,
                paid_at = CASE WHEN paid_cents + ${paid}::bigint >= cents THEN now() ELSE paid_at END WHERE id = ${Number(bill.id)}`;
  }
  return paid;
}
const mondayOf = (d) => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; };
async function taxCron(env, sql, cfg) {
  if (!cfg.taxOn) return;
  // the first bills come a full week after property tax was switched on, so everybody has time to see it coming
  let [st] = await sql`SELECT value FROM economy_config WHERE key = 'bank_tax_start'`;
  if (!st) {
    const first = mondayOf(new Date(Date.now() + 7 * DAY));
    if (first.getTime() < Date.now() + 6 * DAY) first.setUTCDate(first.getUTCDate() + 7);
    await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('bank_tax_start', ${JSON.stringify(first.toISOString())}::jsonb, 'bank') ON CONFLICT (key) DO NOTHING`;
    [st] = await sql`SELECT value FROM economy_config WHERE key = 'bank_tax_start'`;
  }
  const week = mondayOf(new Date());
  if (week.getTime() >= new Date(st.value).getTime()) {
    const key = `bank_tax_week:${week.toISOString().slice(0, 10)}`;
    const [have] = await sql`SELECT 1 AS x FROM economy_config WHERE key = ${key}`;
    if (!have) {
      const live = await liveMap(env).catch(() => null);
      // only bill from a fresh plot list (the game server sends it while it's running)
      if (live?.statusAt && Date.now() - live.statusAt < 2 * DAY && (live.plots || []).length) {
        const [claimed] = await sql`INSERT INTO economy_config (key, value, updated_by) VALUES (${key}, ${JSON.stringify(new Date().toISOString())}::jsonb, 'bank') ON CONFLICT (key) DO NOTHING RETURNING key`;
        if (claimed) await billWeek(env, sql, cfg, live.plots, week);
      }
    }
  }
  // collect what's due (each bill at most once an hour), and mark late ones
  const open = await sql`UPDATE bank_tax_bills SET tried_at = now() WHERE id IN (
                           SELECT id FROM bank_tax_bills WHERE status IN ('due', 'overdue') AND (tried_at IS NULL OR tried_at < now() - interval '1 hour') ORDER BY id LIMIT 40)
                         RETURNING *`;
  for (const b of open) {
    const paid = await collectTax(env, sql, b);
    if (num(b.paid_cents) + paid < num(b.cents) && b.status === "due" && new Date(b.due_at) < new Date()) {
      const [late] = await sql`UPDATE bank_tax_bills SET status = 'overdue' WHERE id = ${Number(b.id)} AND status = 'due' RETURNING id`;
      if (late) {
        await addEvent(sql, b.xuid, "tax_late", `Week of ${String(b.week).slice(0, 10)}`);
        await tell(env, sql, b.xuid, "Property tax overdue", `Your property tax of ${dollars(num(b.cents) - num(b.paid_cents) - paid)} is overdue. It lowers your credit score until it's paid. Pay it in #Bank.`);
      }
    }
  }
}
async function billWeek(env, sql, cfg, plots, week) {
  const byOwner = new Map();
  for (const p of plots) {
    if (!p.owner_xuid || p.kind === "area" || String(p.owner_xuid).startsWith("bank:")) continue;   // (a plot a bank took back for a mortgage)
    const area = plotArea(p), cents = plotTax(area, { freeArea: cfg.taxFreeArea, ratePerBlock: cfg.taxRate });
    if (!cents) continue;
    const o = byOwner.get(p.owner_xuid) || { name: p.owner || "", cents: 0, area: 0, plots: [] };
    o.cents += cents; o.area += area; o.plots.push({ id: p.id, label: p.label || (p.kind === "shop" ? "Shop plot" : "Plot"), area, cents });
    byOwner.set(p.owner_xuid, o);
  }
  if (!byOwner.size) return;
  const ops = new Set((await sql`SELECT xuid FROM players WHERE is_op AND xuid = ANY(${[...byOwner.keys()]}::text[])`).map((r) => r.xuid));
  const due = new Date(Date.now() + TAX_DUE_DAYS * DAY).toISOString();
  for (const [xuid, o] of byOwner) {
    if (ops.has(xuid)) continue;   // operators (staff) don't pay
    const [b] = await sql`INSERT INTO bank_tax_bills (xuid, name, week, plots, area, cents, due_at) VALUES (${xuid}::text, ${o.name}::text, ${week.toISOString().slice(0, 10)}::date, ${JSON.stringify(o.plots.slice(0, 20))}::jsonb, ${o.area}::int, ${o.cents}::bigint, ${due}::timestamptz)
                           ON CONFLICT (xuid, week) DO NOTHING RETURNING *`;
    if (!b) continue;
    await playerAccounts(sql, xuid);
    const paid = await collectTax(env, sql, b);
    await tell(env, sql, xuid, "Property tax", paid >= o.cents ? `This week's property tax (${dollars(o.cents)}) was paid from your bank account.`
      : `This week's property tax is ${dollars(o.cents)}${paid ? ` (${dollars(paid)} paid from your bank)` : ""}. Keep money in your checking, or pay it in #Bank within ${TAX_DUE_DAYS} days.`);
  }
}

// ---------- the 5-minute job ----------
async function loanCron(env, sql) {
  const due = await sql`SELECT * FROM bank_loans WHERE status <> 'paid' AND kind <> 'mortgage' AND (checked_at IS NULL OR checked_at < now() - interval '1 day') ORDER BY checked_at NULLS FIRST LIMIT 40`;
  for (const l of due) {
    const [claim] = await sql`UPDATE bank_loans SET checked_at = now() WHERE id = ${Number(l.id)} AND (checked_at IS NULL OR checked_at < now() - interval '1 day') RETURNING *`;
    if (!claim) continue;
    const ageDays = (Date.now() - new Date(l.created_at).getTime()) / DAY;
    const owed = num(l.total_cents) + num(l.fees_cents) - num(l.paid_cents);
    // a defaulted loan takes whatever is there; an active one takes what's behind schedule
    let want = l.status === "defaulted" ? owed : Math.max(0, dueByNow(num(l.total_cents), l.term_days, ageDays) - num(l.paid_cents)) + (ageDays > l.term_days ? num(l.fees_cents) : 0);
    want = Math.min(owed, want);
    if (want <= 0) continue;
    let paid = 0;
    const sources = l.kind === "business" ? [await loanSource(sql, l)] : [];
    if (l.kind === "personal") { const a = await playerAccounts(sql, l.xuid); sources.push(a.checking.id, a.savings.id); }
    for (const src of sources) {
      if (!src || paid >= want) continue;
      const [fresh] = await sql`SELECT * FROM bank_loans WHERE id = ${Number(l.id)}`;
      paid += await payLoan(env, sql, fresh, src, want - paid, `Daily payment on loan #${l.id}`);
    }
    if (paid >= want || l.status === "defaulted") continue;
    const fee = Math.max(100, Math.round((Math.ceil(num(l.total_cents) / l.term_days) * LATE_FEE_BP) / 10_000));
    const [m] = await sql`UPDATE bank_loans SET missed = missed + 1, fees_cents = fees_cents + ${fee}::bigint WHERE id = ${Number(l.id)} AND status = 'active' RETURNING missed`;
    if (m && m.missed % 3 === 1) {
      await addEvent(sql, l.xuid, "late", `Loan #${l.id}`);
      await tell(env, sql, l.xuid, "Missed loan payment", `Loan #${l.id} is ${dollars(want - paid)} behind. Add money to your ${l.kind === "business" ? "company account" : "checking"} so the next payment goes through. A ${dollars(fee)} late fee was added.`);
    }
    if (ageDays > l.term_days + DEFAULT_AFTER_DAYS) {
      const [d] = await sql`UPDATE bank_loans SET status = 'defaulted' WHERE id = ${Number(l.id)} AND status = 'active' RETURNING id`;
      if (d) {
        await addEvent(sql, l.xuid, "default", `Loan #${l.id}`);
        await tell(env, sql, l.xuid, "Loan in default", `Loan #${l.id} is in default. Money that comes into your ${l.kind === "business" ? "company account" : "accounts"} goes to it until it's paid, and you can't borrow again until then.`);
      }
    }
  }
}
async function savingsCron(sql, cfg) {
  if (!(cfg.savingsBp > 0)) return;
  const rows = await sql`SELECT id, balance_cents FROM bank_accounts WHERE kind = 'savings' AND bank_id IS NULL AND balance_cents > 0 AND (interest_at IS NULL OR interest_at < now() - interval '1 day') LIMIT 200`;
  for (const a of rows) {
    const [claim] = await sql`UPDATE bank_accounts SET interest_at = now() WHERE id = ${Number(a.id)} AND (interest_at IS NULL OR interest_at < now() - interval '1 day') RETURNING balance_cents`;
    if (!claim) continue;
    const i = savingsDaily(num(claim.balance_cents), cfg.savingsBp);
    if (i > 0) await credit(sql, Number(a.id), i, "interest", "Savings interest");
  }
}
async function profitCron(env, sql) {
  const due = await sql`SELECT * FROM companies WHERE status = 'active' AND frozen_at IS NULL AND profit_share_bp > 0 AND (profit_shared_at IS NULL OR profit_shared_at < now() - interval '7 days') LIMIT 10`;
  for (const c of due) {
    const since = c.profit_shared_at || new Date(Date.now() - 7 * DAY).toISOString();
    const [claim] = await sql`UPDATE companies SET profit_shared_at = now() WHERE id = ${Number(c.id)} AND profit_share_bp > 0 AND (profit_shared_at IS NULL OR profit_shared_at < now() - interval '7 days') RETURNING id`;
    if (!claim) continue;
    const acct = await companyAccount(sql, Number(c.id), c.name);
    const [{ inc }] = await sql`SELECT COALESCE(sum(cents), 0)::bigint AS inc FROM bank_tx WHERE account_id = ${Number(acct.id)} AND kind IN ('sale', 'invoice', 'build job') AND cents > 0 AND created_at > ${since}::timestamptz`;
    const pool = Math.floor((num(inc) * num(c.profit_share_bp)) / 10_000);
    const holders = await sql`SELECT xuid, name, shares FROM stock_holdings WHERE company_id = ${Number(c.id)} AND shares > 0`;
    const totalShares = holders.reduce((a, h) => a + Number(h.shares), 0);
    if (!pool || !totalShares) continue;
    const per = pool / totalShares;
    let paidOut = 0, paidTo = 0;
    for (const h of holders) {
      if (h.xuid === c.owner_xuid) continue;   // the Founder's part stays in the company
      const cut = Math.floor(per * Number(h.shares));
      if (cut <= 0) continue;
      const to = (await playerAccounts(sql, h.xuid)).checking.id;
      const ok = await transfer(sql, acct.id, to, cut, { kindOut: "profit share", kindIn: "profit share", memoOut: `Profit share to ${h.name}`, memoIn: `Profit share from ${c.name} ($${c.ticker})` });
      if (ok === null) break;   // the account ran dry
      paidOut += cut; paidTo += 1;
      await tell(env, sql, h.xuid, "Profit share", `${c.name} paid you ${dollars(cut)}: your cut of this week's profits for ${Number(h.shares).toLocaleString("en-US")} shares.`);
    }
    if (paidOut) await logCo(sql, Number(c.id), "Bank", "profit share", `${dollars(paidOut)} to ${paidTo} shareholder${paidTo === 1 ? "" : "s"}`);
  }
}
// A company that closed: whatever is left in its account goes to its Founder's checking.
async function closedCron(env, sql) {
  const rows = await sql`SELECT a.id, a.balance_cents, c.owner_xuid, c.name, c.institution FROM bank_accounts a JOIN companies c ON c.id = a.company_id
                          WHERE a.kind = 'company' AND c.status <> 'active' AND a.balance_cents > 0 LIMIT 20`;
  for (const r of rows) {
    if (r.institution === "agency") {   // a government agency's money goes back to the government, never to a person
      const gov = await government(sql);
      if (gov) await transfer(sql, Number(r.id), (await companyAccount(sql, gov.id, gov.name)).id, num(r.balance_cents), { kindOut: "closed", kindIn: "agency", memoOut: `Closed: returned to ${gov.name}`, memoIn: `${r.name} closed` });
      continue;
    }
    const to = (await playerAccounts(sql, r.owner_xuid)).checking.id;
    const ok = await transfer(sql, Number(r.id), to, num(r.balance_cents), { kindOut: "closed", kindIn: "received", memoOut: "Company closed: paid to the Founder", memoIn: `${r.name} closed: what was left in its account` });
    if (ok !== null) await tell(env, sql, r.owner_xuid, "Company account closed", `${r.name} closed, so the ${dollars(num(r.balance_cents))} in its account went to your checking.`);
  }
}
export async function cron(env) {
  const sql = getDb(env);
  const cfg = await settings(sql);
  for (const job of [() => closedCron(env, sql), () => loanCron(env, sql), async () => (await import("./mortgages.js")).mortgageCron(env, sql), () => cardCron(env, sql), () => savingsCron(sql, cfg), () => bankSavingsCron(sql), () => taxCron(env, sql, cfg), () => profitCron(env, sql), () => standingCron(env, sql)]) {
    try { await job(); } catch (e) { console.error("bank job failed", e); }
  }
}

// ---------- the game server ----------
async function pluginOnly(request, env) {
  const { checkSecret } = await import("./plugin.js");
  await checkSecret(request, env);
  return getDb(env);
}
// POST /api/plugin/bank/cards { xuids: [...] } -> { cards: { xuid: main card }, lists: { xuid: [every card] } }
// The plugin keeps this for each online player who carries a card, so a purchase in game never waits for the website.
// (`cards` is the shape plugins before 2.138 read: the player's main card.)
export async function pluginCards(request, env) {
  const sql = await pluginOnly(request, env);
  const body = await readJson(request, 65536);
  const xuids = (Array.isArray(body.xuids) ? body.xuids : []).map(String).filter((x) => /^\d{1,20}$/.test(x)).slice(0, 200);
  const industry = await import("./industry.js").then((m) => m.pluginInfo(sql)).catch((e) => { console.error("license info failed", e); return {}; });
  Object.assign(industry, await import("./government.js").then((m) => m.pluginInfo(sql)).catch((e) => { console.error("government info failed", e); return {}; }));
  Object.assign(industry, await import("./construction.js").then((m) => m.pluginInfo(sql)).catch((e) => { console.error("build site info failed", e); return {}; }));
  if (!xuids.length) return json({ ok: true, cards: {}, lists: {}, unbanked: await unbankedCompanies(sql), ...industry });
  const cfg = await settings(sql);
  const [rows, checks] = await Promise.all([
    sql`SELECT c.*, b.name AS bank_name, n.name AS network_name, (SELECT balance_cents FROM bank_accounts a WHERE a.kind = 'company' AND a.company_id = c.company_id) AS company_balance,
               (SELECT COALESCE(sum(t.cents), 0) FROM bank_card_tx t WHERE t.card_id = c.id AND t.kind = 'charge' AND t.created_at >= date_trunc('day', now())) AS spent_today
          FROM bank_cards c LEFT JOIN companies b ON b.id = c.bank_id LEFT JOIN companies n ON n.id = c.network_id
         WHERE c.xuid = ANY(${xuids}::text[]) AND c.closed_at IS NULL ORDER BY c.is_primary DESC, c.id`,
    sql`SELECT xuid, balance_cents FROM bank_accounts WHERE kind = 'checking' AND xuid = ANY(${xuids}::text[])`,
  ]);
  const checking = new Map(checks.map((r) => [r.xuid, num(r.balance_cents)]));
  const cards = {}, lists = {};
  for (const c of rows) {
    const off = c.frozen || !cfg.cardsOn;
    const one = { id: Number(c.id), last4: c.last4, mode: c.mode, frozen: Boolean(off), available: off ? 0 : spendOf(c, checking.get(c.xuid) || 0),
                  label: c.label, kind: c.kind, color: c.color, bank: c.bank_name || "Bank", network: c.network_name || "", primary: c.is_primary };
    (lists[c.xuid] ||= []).push(one);
    if (!cards[c.xuid]) cards[c.xuid] = one;
  }
  return json({ ok: true, cards, lists, unbanked: await unbankedCompanies(sql), ...industry });
}

// POST /api/plugin/bank/card-charges { charges: [{ ref, xuid, last4, cents, merchant }] } -> { done: [refs] }
export async function pluginCharges(request, env) {
  const sql = await pluginOnly(request, env);
  const body = await readJson(request, 262144);
  const done = [];
  for (const ch of (Array.isArray(body.charges) ? body.charges : []).slice(0, 200)) {
    const ref = String(ch?.ref || "").slice(0, 64), xuid = String(ch?.xuid || ""), cents = Math.round(Number(ch?.cents));
    if (!ref || !/^\d{1,20}$/.test(xuid) || !(cents > 0 && cents <= MAX_AMOUNT)) { if (ref) done.push(ref); continue; }
    const [seen] = await sql`SELECT 1 AS x FROM bank_card_tx WHERE ref = ${ref}`;
    if (seen) { done.push(ref); continue; }
    try {
      await applyCharge(sql, xuid, ch.last4 ? String(ch.last4).slice(0, 4) : null, cents, String(ch.merchant || "Purchase in game"), ref);   // (no card any more: nothing to put it on)
      done.push(ref);
    } catch (e) {
      if (/duplicate key/.test(String(e.message))) done.push(ref);
      else console.error("card charge failed", e);
    }
  }
  return json({ ok: true, done });
}
// POST /api/plugin/bank/deposits { deposits: [{ ref, company, cents, memo }] } -> { done: [refs], rejected: [refs] }
// Sales in game for a company (Cash Registers, shop chests in its plot) go into the company account.
// company "government": police fines, bail and court fees go into the government's account.
export async function pluginDeposits(request, env) {
  const sql = await pluginOnly(request, env);
  const body = await readJson(request, 262144);
  const done = [], rejected = [];
  for (const d of (Array.isArray(body.deposits) ? body.deposits : []).slice(0, 200)) {
    const ref = String(d?.ref || "").slice(0, 64), company = Math.floor(Number(d?.company) || 0), cents = Math.round(Number(d?.cents));
    if (!ref) continue;
    if (d?.company === "government") {   // police fines, bail and court fees (GalaxyLink police.py)
      if (!(cents > 0 && cents <= MAX_AMOUNT)) { rejected.push(ref); continue; }
      try {
        // to the agency it belongs to (d.agency: "dmv", "police"...), or the government. No government yet: the money just
        // leaves the economy (a fine is still a fine)
        const { govIncome } = await import("./government.js");
        const agency = /^[a-z]{2,12}$/.test(String(d.agency || "")) ? String(d.agency) : null;
        await govIncome(sql, agency, cents, !agency || agency === "police" || agency === "courts" ? "fine" : "fee", String(d.memo || "Fine").slice(0, 120), ref);
        done.push(ref);
      } catch (e) {
        if (/duplicate key/.test(String(e.message))) done.push(ref);
        else console.error("government deposit failed", e);
      }
      continue;
    }
    if (!company || !(cents > 0 && cents <= MAX_AMOUNT)) { rejected.push(ref); continue; }
    try {
      if (await companyIncome(env, sql, company, cents, "sale", String(d.memo || "Sale in game").slice(0, 120), ref)) done.push(ref);
      else rejected.push(ref);   // the company is gone: the plugin pays its owner instead
    } catch (e) {
      if (/duplicate key/.test(String(e.message))) done.push(ref);
      else console.error("company deposit failed", e);
    }
  }
  return json({ ok: true, done, rejected });
}

// ---------- staff (Control Panel > Economy > Bank) ----------
const staffOnly = async (request, env) => {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!can(who.user, "manage_economy")) throw new HttpError(403, "Only staff who manage the economy can do that.");
  return { sql, who };
};
// GET /api/bank/admin
export async function adminView(request, env) {
  const { sql } = await staffOnly(request, env);
  const [cfg, [totals], taxes, loans, disputes, [start]] = await Promise.all([
    settings(sql),
    sql`SELECT COALESCE(sum(balance_cents) FILTER (WHERE kind <> 'company'), 0)::bigint AS players, COALESCE(sum(balance_cents) FILTER (WHERE kind = 'company'), 0)::bigint AS companies,
               (SELECT COALESCE(sum(total_cents + fees_cents - paid_cents), 0) FROM bank_loans WHERE status <> 'paid')::bigint AS loans,
               (SELECT COALESCE(sum(owed_cents), 0) FROM bank_cards WHERE closed_at IS NULL)::bigint AS cards, (SELECT count(*) FROM bank_cards WHERE closed_at IS NULL)::int AS card_count,
               (SELECT count(*) FROM bank_places)::int AS places FROM bank_accounts`,
    sql`SELECT id, xuid, name, week, area, cents, paid_cents, status, due_at FROM bank_tax_bills WHERE status IN ('due', 'overdue') ORDER BY status DESC, due_at LIMIT 100`,
    sql`SELECT * FROM bank_loans WHERE status <> 'paid' ORDER BY status DESC, id DESC LIMIT 100`,
    sql`SELECT k.*, COALESCE(c.name, k.posted_by) AS company, c.ticker FROM bank_contracts k LEFT JOIN companies c ON c.id = k.company_id WHERE k.status = 'disputed' ORDER BY k.submitted_at LIMIT 50`,
    sql`SELECT value FROM economy_config WHERE key = 'bank_tax_start'`,
  ]);
  return json({
    ok: true, settings: cfg, taxStartsAt: start?.value || null,
    ranks: (await sql`SELECT id, name, priority FROM ranks ORDER BY priority, id`).map((r) => ({ id: r.id, name: r.name, priority: r.priority ?? 100, deposit: depositForPriority(r.priority ?? 100) })),
    depositDefaults: { base: DEPOSIT_BASE, plus: depositForPriority(60), pro: depositForPriority(50) },
    totals: { players: num(totals.players), companies: num(totals.companies), loans: num(totals.loans), cards: num(totals.cards), cardCount: totals.card_count, places: totals.places },
    taxes: taxes.map((t) => ({ id: Number(t.id), name: t.name, week: t.week, area: t.area, cents: num(t.cents), paid: num(t.paid_cents), status: t.status, dueAt: t.due_at })),
    loans: loans.map((l) => ({ ...shapeLoan(l), name: l.name })),
    disputes: disputes.map((k) => ({ id: Number(k.id), company: k.company, ticker: k.ticker, title: k.title, pay: num(k.pay_cents), contractor: k.contractor_name, note: k.note, answer: k.answer, build: k.build_job_id ? Number(k.build_job_id) : null, at: k.submitted_at })),
  });
}
// POST /api/bank/admin/settings { taxOn, taxFreeArea, taxRate (cents per block), savingsBp, loansOn, cardsOn }
export async function adminSettings(request, env) {
  const { sql, who } = await staffOnly(request, env);
  const b = await readJson(request);
  const cur = await settings(sql);
  const intIn = (v, lo, hi, d) => { const n = Math.round(Number(v)); return n >= lo && n <= hi ? n : d; };
  const next = {
    taxOn: b.taxOn === undefined ? cur.taxOn : Boolean(b.taxOn),
    taxFreeArea: intIn(b.taxFreeArea, 0, 1_000_000, cur.taxFreeArea),
    taxRate: intIn(b.taxRate, 0, 100_000, cur.taxRate),
    savingsBp: intIn(b.savingsBp, 0, 1000, cur.savingsBp),
    loansOn: b.loansOn === undefined ? cur.loansOn : Boolean(b.loansOn),
    cardsOn: b.cardsOn === undefined ? cur.cardsOn : Boolean(b.cardsOn),
    cashAtAtm: b.cashAtAtm === undefined ? cur.cashAtAtm : Boolean(b.cashAtAtm),
    primaryBank: cur.primaryBank || null,
    depositLimits: b.depositLimits === undefined ? cur.depositLimits || {} : Object.fromEntries(Object.entries(b.depositLimits || {})
      .filter(([k, v]) => /^(base|plus|pro|rank:\d+)$/.test(k) && Number(v) > 0).map(([k, v]) => [k, Math.min(MAX_AMOUNT, Math.round(Number(v)))])),
  };
  await sql`INSERT INTO economy_config (key, value, updated_by) VALUES ('bank', ${JSON.stringify(next)}::jsonb, ${who.user.username}::text)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  return json({ ok: true, settings: next, message: "Bank settings saved." });
}
// POST /api/bank/admin/taxes/:id/waive
export async function adminWaive(request, env, ctx, url, params) {
  const { sql } = await staffOnly(request, env);
  const [b] = await sql`UPDATE bank_tax_bills SET status = 'waived' WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND status IN ('due', 'overdue') RETURNING xuid`;
  if (!b) throw new HttpError(404, "That bill isn't open.");
  return json({ ok: true, message: "Bill waived." });
}

export const routes = [
  ["GET", "/api/bank", overview],
  ["GET", "/api/bank/activity", activity],
  ["POST", "/api/bank/deposit", deposit],
  ["POST", "/api/bank/withdraw", withdraw],
  ["POST", "/api/bank/move", move],
  ["POST", "/api/bank/send", send],
  ["POST", "/api/bank/loans", takeLoan],
  ["POST", "/api/bank/loans/:id/pay", loanPay],
  ["GET", "/api/bank/company/:id", companyView],
  ["POST", "/api/bank/company/:id/move", companyMove],
  ["POST", "/api/bank/company/:id/bank", companySetBank],
  ["POST", "/api/bank/company/:id/loan", companyLoan],
  ["POST", "/api/bank/company/:id/profit-share", setProfitShare],
  ["POST", "/api/bank/taxes/:id/pay", taxPay],
  ["GET", "/api/bank/admin", adminView],
  ["POST", "/api/bank/admin/settings", adminSettings],
  ["POST", "/api/bank/admin/taxes/:id/waive", adminWaive],
  ["POST", "/api/plugin/bank/cards", pluginCards],
  ["POST", "/api/plugin/bank/card-charges", pluginCharges],
  ["POST", "/api/plugin/bank/deposits", pluginDeposits],
];
