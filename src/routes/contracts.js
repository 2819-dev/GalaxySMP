// Contracts (#Bank > Contracts, /bank in game): a company posts a paid job ("build me a house for $5,000"), a player
// accepts it, does the work and marks it finished, and the company approves it.
// Money: posting moves the pay out of the company account into the contract (held, like escrow). Approving pays the
// contractor's checking account. Cancelling an open contract, or a contract that runs out, puts the money back.
// A company that doesn't answer a finished contract within 5 days pays automatically; a rejected contract goes back to
// the contractor (twice at most), after that it goes to staff, who pay it or refund it.
// Build jobs (construction.js, Galaxy Business > Jobs > Build jobs) use the same contracts: every stage of an approved plan is
// one row here with build_job_id and stage set. The client pays (client_xuid, or their company in company_id) and the
// construction company earns it (payee_company_id). Holding, reviewing, paying by itself and staff decisions are shared.
// Every state change is ONE statement guarded by the state we read, so a contract can only ever be paid or refunded once.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, dollars } from "./stocks.js";
import { companyAccount, playerAccounts, tell, afterIncome } from "./bank.js";
import { CONTRACT_MIN, CONTRACT_MAX, CONTRACT_DAYS, CONTRACT_REVIEW_DAYS, CONTRACT_OPEN_DAYS, MAX_OPEN_CONTRACTS } from "../../public/js/bank-math.js";

const num = (v) => Number(v || 0);
const idOf = (v) => Math.floor(Number(v) || 0);

async function start(request, env, write = "") {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (write) await rateLimit(env, "POLL_LIMITER", `contract:${write}:${who.user.id}`);
  return { sql, who };
}
async function leaderOf(sql, xuid, companyId) {
  const [c] = await sql`SELECT c.* FROM companies c WHERE c.id = ${companyId}::bigint AND c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency'
                          AND (c.owner_xuid = ${xuid}::text OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid}::text AND m.role = 'cofounder'))`;
  return c || null;
}
async function load(sql, id) {
  const [k] = await sql`SELECT k.*, COALESCE(c.name, k.posted_by) AS company, c.ticker, COALESCE(k.client_xuid, c.owner_xuid) AS owner_xuid, p.owner_xuid AS payee_owner
                          FROM bank_contracts k LEFT JOIN companies c ON c.id = k.company_id LEFT JOIN companies p ON p.id = k.payee_company_id WHERE k.id = ${idOf(id)}::bigint`;
  if (!k) throw new HttpError(404, "That contract doesn't exist.");
  return k;
}
function shape(k, viewer) {
  return {
    id: Number(k.id), company: { id: Number(k.company_id), name: k.company, ticker: k.ticker }, title: k.title, description: k.description, pay: num(k.pay_cents),
    days: k.days, status: k.status, contractor: k.contractor_name || null, mine: Boolean(viewer && k.contractor_xuid === viewer), note: k.note, answer: k.answer,
    rejections: k.rejections, deadlineAt: k.deadline_at, submittedAt: k.submitted_at, postedBy: k.posted_by, at: k.created_at, closedAt: k.closed_at,
  };
}
// who may answer for the side that pays, and for the side that does the work
const isPayer = async (sql, xuid, k) => k.client_xuid === xuid || Boolean(k.company_id && (await leaderOf(sql, xuid, Number(k.company_id))));
const isWorker = async (sql, xuid, k) => (k.build_job_id ? Boolean(await leaderOf(sql, xuid, Number(k.payee_company_id))) : k.contractor_xuid === xuid);
const workerXuid = (k) => (k.build_job_id ? k.payee_owner : k.contractor_xuid);
const jobUrl = (k) => (k.build_job_id ? `/biz/#/jobs/build/${Number(k.build_job_id)}` : undefined);
const say = (env, sql, xuids, title, body, k) => tell(env, sql, xuids, title, body, k.build_job_id ? `build-${k.build_job_id}` : "bank", jobUrl(k));
const builds = () => import("./construction.js");
const companyMemo = (k) => `Contract #${k.id}: ${k.title}`.slice(0, 140);

// Pays the contract to the contractor's checking, or the construction company's account (from: the states it may be paid
// from). Returns true if this call paid it.
export async function release(env, sql, k, from, why) {
  const to = k.build_job_id ? await companyAccount(sql, Number(k.payee_company_id), k.contractor_name) : (await playerAccounts(sql, k.contractor_xuid)).checking;
  const [r] = await sql`
    WITH u AS (UPDATE bank_contracts SET status = 'done', closed_at = now(), answer = CASE WHEN ${why}::text = '' THEN answer ELSE ${why}::text END
                WHERE id = ${Number(k.id)}::bigint AND status = ANY(${from}::text[]) RETURNING id, pay_cents),
    a AS (UPDATE bank_accounts SET balance_cents = balance_cents + (SELECT pay_cents FROM u) WHERE id = ${Number(to.id)}::bigint AND EXISTS (SELECT 1 FROM u) RETURNING id, balance_cents),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT a.id, u.pay_cents, a.balance_cents, ${k.build_job_id ? "build job" : "contract"}::text, ${`Contract #${k.id} from ${k.company}: ${k.title}`.slice(0, 140)}::text FROM a, u RETURNING 1)
    SELECT count(*)::int AS n FROM u`;
  if (!r?.n) return false;
  if (k.build_job_id) {
    await afterIncome(env, sql, Number(k.payee_company_id), Number(to.id), num(k.pay_cents), "build job").catch((e) => console.error("build income failed", e));
    await (await builds()).stageClosed(env, sql, k);
    return true;
  }
  await tell(env, sql, k.contractor_xuid, "Contract paid", `${k.company} paid ${dollars(num(k.pay_cents))} into your checking for "${k.title}".`);
  return true;
}
// Gives the held money back to the company account (a build job's client may be a player: their checking).
export async function refund(env, sql, k, from, status = "cancelled", why = "") {
  const acct = k.company_id ? await companyAccount(sql, Number(k.company_id), k.company) : (await playerAccounts(sql, k.client_xuid)).checking;
  const [r] = await sql`
    WITH u AS (UPDATE bank_contracts SET status = ${status}::text, closed_at = now(), answer = CASE WHEN ${why}::text = '' THEN answer ELSE ${why}::text END
                WHERE id = ${Number(k.id)}::bigint AND status = ANY(${from}::text[]) RETURNING id, pay_cents),
    a AS (UPDATE bank_accounts SET balance_cents = balance_cents + (SELECT pay_cents FROM u) WHERE id = ${Number(acct.id)}::bigint AND EXISTS (SELECT 1 FROM u) RETURNING id, balance_cents),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT a.id, u.pay_cents, a.balance_cents, ${k.build_job_id ? "build job refund" : "contract refund"}::text, ${companyMemo(k)}::text FROM a, u RETURNING 1)
    SELECT count(*)::int AS n FROM u`;
  return Boolean(r?.n);
}

// GET /api/bank/contracts -> open contracts, ones you work on, and ones your companies posted
export async function list(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const x = who.xuid || "";
  const [open, mine, posted, companies] = await Promise.all([
    sql`SELECT k.*, c.name AS company, c.ticker, c.owner_xuid FROM bank_contracts k JOIN companies c ON c.id = k.company_id AND c.status = 'active' AND c.visibility IS DISTINCT FROM 'private'
         WHERE k.status = 'open' ORDER BY k.pay_cents DESC, k.id DESC LIMIT 100`,
    x ? sql`SELECT k.*, c.name AS company, c.ticker, c.owner_xuid FROM bank_contracts k JOIN companies c ON c.id = k.company_id
             WHERE k.contractor_xuid = ${x} AND (k.status IN ('accepted', 'submitted', 'disputed') OR k.closed_at > now() - interval '14 days') ORDER BY k.id DESC LIMIT 50` : [],
    x ? sql`SELECT k.*, c.name AS company, c.ticker, c.owner_xuid FROM bank_contracts k JOIN companies c ON c.id = k.company_id AND c.status = 'active'
             WHERE (c.owner_xuid = ${x} OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${x} AND m.role = 'cofounder'))
               AND k.build_job_id IS NULL AND (k.status NOT IN ('done', 'cancelled') OR k.closed_at > now() - interval '14 days') ORDER BY k.id DESC LIMIT 100` : [],
    x ? sql`SELECT c.id, c.name, c.ticker, COALESCE(a.balance_cents, 0) AS balance FROM companies c LEFT JOIN bank_accounts a ON a.company_id = c.id AND a.kind = 'company'
             WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency' AND (c.owner_xuid = ${x} OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${x} AND m.role = 'cofounder')) ORDER BY c.name` : [],
  ]);
  return json({
    ok: true, linked: Boolean(x),
    open: open.map((k) => ({ ...shape(k, x), own: k.owner_xuid === x || posted.some((p) => Number(p.id) === Number(k.id)) })),
    mine: mine.map((k) => shape(k, x)), posted: posted.map((k) => shape(k, x)),
    companies: companies.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, balance: num(c.balance) })),
    rules: { min: CONTRACT_MIN, max: CONTRACT_MAX, days: CONTRACT_DAYS, reviewDays: CONTRACT_REVIEW_DAYS, openDays: CONTRACT_OPEN_DAYS, maxOpen: MAX_OPEN_CONTRACTS },
  });
}

// POST /api/bank/contracts { company, title, description, pay (cents), days }   (Founder or Co-Founder)
export async function post(request, env) {
  const { sql, who } = await start(request, env, "post");
  const b = await readJson(request);
  const c = await leaderOf(sql, who.xuid, idOf(b.company));
  if (!c) throw new HttpError(403, "Only the Founder or a Co-Founder can post a contract for that company.");
  if (c.frozen_at) throw new HttpError(423, "That company is frozen by staff.");
  const title = await clean(sql, b.title, 80, "Title");
  if (title.length < 4) throw new HttpError(400, "Give the contract a title (what needs doing).");
  const description = String(b.description || "").trim() ? await clean(sql, b.description, 1000, "Details") : "";
  const pay = Math.round(Number(b.pay));
  if (!(pay >= CONTRACT_MIN && pay <= CONTRACT_MAX)) throw new HttpError(400, `Pay must be between ${dollars(CONTRACT_MIN)} and ${dollars(CONTRACT_MAX)}.`);
  const days = Number(b.days);
  if (!CONTRACT_DAYS.includes(days)) throw new HttpError(400, `Pick ${CONTRACT_DAYS.join(", ")} days to finish.`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM bank_contracts WHERE company_id = ${Number(c.id)} AND build_job_id IS NULL AND status IN ('open', 'accepted', 'submitted', 'disputed')`;
  if (n >= MAX_OPEN_CONTRACTS) throw new HttpError(429, `A company can have ${MAX_OPEN_CONTRACTS} contracts going at once.`);
  const acct = await companyAccount(sql, Number(c.id), c.name);
  // take the pay from the company account and post the contract, in one statement
  const [r] = await sql`
    WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${pay}::bigint WHERE id = ${Number(acct.id)}::bigint AND balance_cents >= ${pay}::bigint RETURNING id, balance_cents),
    k AS (INSERT INTO bank_contracts (company_id, posted_by, title, description, pay_cents, days) SELECT ${Number(c.id)}::bigint, ${who.name}::text, ${title}::text, ${description}::text, ${pay}::bigint, ${days}::int FROM d RETURNING id),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT d.id, ${-pay}::bigint, d.balance_cents, 'contract', 'Contract #' || k.id || ': ' || ${title}::text FROM d, k RETURNING 1)
    SELECT (SELECT id FROM k) AS id`;
  if (!r?.id) throw new HttpError(409, `${c.name}'s account needs ${dollars(pay)} to post this. Add money in #Bank > Business.`);
  return json({ ok: true, id: Number(r.id), message: `Posted. ${dollars(pay)} is held for the contract until it's done (or comes back if you cancel it).` });
}

// POST /api/bank/contracts/:id/accept   (any linked player who doesn't run the company)
export async function accept(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "acc");
  const k = await load(sql, params.id);
  if (await leaderOf(sql, who.xuid, Number(k.company_id))) throw new HttpError(400, "You run that company, so you can't take its contract.");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM bank_contracts WHERE contractor_xuid = ${who.xuid} AND status IN ('accepted', 'submitted')`;
  if (n >= 5) throw new HttpError(429, "You're working on 5 contracts. Finish one first.");
  const [r] = await sql`UPDATE bank_contracts SET status = 'accepted', contractor_xuid = ${who.xuid}::text, contractor_name = ${who.name}::text, accepted_at = now(),
                          deadline_at = now() + make_interval(days => days), note = '', answer = '', rejections = 0
                         WHERE id = ${Number(k.id)} AND status = 'open' RETURNING deadline_at`;
  if (!r) throw new HttpError(409, "Someone else took this contract first.");
  await tell(env, sql, k.owner_xuid, "Contract accepted", `${who.name} took your contract "${k.title}".`);
  return json({ ok: true, message: `It's yours. Finish it by ${new Date(r.deadline_at).toUTCString().slice(0, 16)}, then mark it finished.` });
}

// POST /api/bank/contracts/:id/submit { note }   (the contractor): the work is done
export async function submit(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "sub");
  const body = await readJson(request);
  const k = await load(sql, params.id);
  if (!(await isWorker(sql, who.xuid, k))) throw new HttpError(403, k.build_job_id ? "Only the construction company's Founder or a Co-Founder can do that." : "That isn't your contract.");
  if (k.build_job_id) await (await builds()).assertCanSubmit(sql, k);
  const note = String(body.note || "").trim() ? await clean(sql, body.note, 300, "Note") : "";
  const [r] = await sql`UPDATE bank_contracts SET status = 'submitted', submitted_at = now(), note = ${note}::text WHERE id = ${Number(k.id)} AND status = 'accepted'
                          AND ((build_job_id IS NULL AND contractor_xuid = ${who.xuid}) OR EXISTS (SELECT 1 FROM build_jobs j WHERE j.id = build_job_id AND j.status = 'building')) RETURNING id`;
  if (!r) throw new HttpError(409, "This contract can't be marked finished right now.");
  if (k.build_job_id) await say(env, sql, k.owner_xuid, "Stage finished", `${k.contractor_name} finished "${k.title}". Look at the work and approve it within ${CONTRACT_REVIEW_DAYS} days, or it pays automatically.`, k);
  else await tell(env, sql, k.owner_xuid, "Contract finished", `${who.name} finished "${k.title}". Check the work and approve it in #Bank > Contracts within ${CONTRACT_REVIEW_DAYS} days, or it pays automatically.`);
  return json({ ok: true, message: `Sent to ${k.company}. If they don't answer within ${CONTRACT_REVIEW_DAYS} days, you're paid automatically.` });
}

// POST /api/bank/contracts/:id/review { approve: true | false, reason }   (Founder or Co-Founder)
export async function review(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "rev");
  const body = await readJson(request);
  const k = await load(sql, params.id);
  if (!(await isPayer(sql, who.xuid, k))) throw new HttpError(403, k.build_job_id ? "Only the client can do that." : "Only the company's Founder or a Co-Founder can do that.");
  if (k.status !== "submitted") throw new HttpError(409, "There's nothing to review on this contract.");
  if (body.approve) {
    if (!(await release(env, sql, k, ["submitted"], ""))) throw new HttpError(409, "This contract was already handled.");
    return json({ ok: true, message: `Paid ${dollars(num(k.pay_cents))} to ${k.contractor_name}.` });
  }
  const reason = await clean(sql, body.reason || "", 300, "Reason");
  if (reason.length < 4) throw new HttpError(400, "Say what still needs doing.");
  if (k.rejections >= 2) {
    const [r] = await sql`UPDATE bank_contracts SET status = 'disputed', answer = ${reason}::text WHERE id = ${Number(k.id)} AND status = 'submitted' RETURNING id`;
    if (!r) throw new HttpError(409, "This contract was already handled.");
    await say(env, sql, workerXuid(k), "Contract sent to staff", `${k.company} turned down "${k.title}" a third time, so staff will decide who gets the money.`, k);
    return json({ ok: true, message: "This is the third time, so staff will look at it and decide." });
  }
  const [r] = await sql`UPDATE bank_contracts SET status = 'accepted', answer = ${reason}::text, rejections = rejections + 1, submitted_at = NULL,
                          deadline_at = GREATEST(deadline_at, now() + interval '2 days') WHERE id = ${Number(k.id)} AND status = 'submitted' RETURNING id`;
  if (!r) throw new HttpError(409, "This contract was already handled.");
  await say(env, sql, workerXuid(k), k.build_job_id ? "Stage needs more work" : "Contract needs more work", `${k.company}: ${reason}`, k);
  return json({ ok: true, message: `Sent back to ${k.contractor_name} with your note.` });
}

// POST /api/bank/contracts/:id/cancel   (the company: only while nobody has taken it)
// POST /api/bank/contracts/:id/drop     (the contractor: gives the contract back, it opens again)
export async function cancel(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "can");
  const k = await load(sql, params.id);
  if (k.build_job_id) throw new HttpError(400, "This is a stage of a build job. Open the job to end it.");
  if (!(await leaderOf(sql, who.xuid, Number(k.company_id)))) throw new HttpError(403, "Only the company's Founder or a Co-Founder can cancel it.");
  if (k.status !== "open") throw new HttpError(409, k.status === "accepted" ? `${k.contractor_name} is working on it. Ask them to drop it first.` : "This contract can't be cancelled now.");
  if (!(await refund(env, sql, k, ["open"]))) throw new HttpError(409, "Someone took it just now.");
  return json({ ok: true, message: `Cancelled. ${dollars(num(k.pay_cents))} went back to ${k.company}'s account.` });
}
export async function drop(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "drop");
  const k = await load(sql, params.id);
  const [r] = await sql`UPDATE bank_contracts SET status = 'open', contractor_xuid = NULL, contractor_name = NULL, accepted_at = NULL, deadline_at = NULL, note = '', answer = '', rejections = 0
                         WHERE id = ${Number(k.id)} AND status = 'accepted' AND contractor_xuid = ${who.xuid} RETURNING id`;
  if (!r) throw new HttpError(409, "You can only drop a contract you're working on (and haven't marked finished).");
  await tell(env, sql, k.owner_xuid, "Contract dropped", `${who.name} dropped "${k.title}". It's open again.`);
  return json({ ok: true, message: "Dropped. It's open for someone else now." });
}

// POST /api/bank/contracts/:id/decide { pay: true | false }   (staff, for a disputed contract)
export async function decide(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  if (!can(who.user, "manage_economy")) throw new HttpError(403, "Only staff who manage the economy can decide contracts.");
  const k = await load(sql, params.id);
  const body = await readJson(request);
  const ok = body.pay ? await release(env, sql, k, ["disputed"], `Staff paid it (${who.user.username}).`) : await refund(env, sql, k, ["disputed"], "cancelled", `Staff refunded it (${who.user.username}).`);
  if (!ok) throw new HttpError(409, "That contract isn't waiting for staff.");
  await say(env, sql, [workerXuid(k), k.owner_xuid], "Contract decided", `Staff decided "${k.title}": ${body.pay ? `${k.contractor_name} is paid` : `the money went back to ${k.company}`}.`, k);
  if (k.build_job_id && !body.pay) await (await builds()).endJob(env, sql, Number(k.build_job_id), "Staff refunded a stage, so the job ended.");
  return json({ ok: true, message: body.pay ? "Paid to the contractor." : (k.build_job_id ? "Refunded to the client." : "Refunded to the company.") });
}

// Every few minutes: pay finished contracts the company didn't answer, reopen ones past their deadline, close old open ones.
export async function cron(env) {
  const sql = getDb(env);
  const late = await sql`SELECT k.*, COALESCE(c.name, k.posted_by) AS company, c.ticker, COALESCE(k.client_xuid, c.owner_xuid) AS owner_xuid FROM bank_contracts k LEFT JOIN companies c ON c.id = k.company_id
                          WHERE k.status = 'submitted' AND k.submitted_at < now() - make_interval(days => ${CONTRACT_REVIEW_DAYS}::int) LIMIT 20`;
  for (const k of late) await release(env, sql, k, ["submitted"], "Paid automatically: nobody answered in time.").catch((e) => console.error("contract auto-pay failed", e));
  const overdue = await sql`UPDATE bank_contracts k SET status = 'open', contractor_xuid = NULL, contractor_name = NULL, accepted_at = NULL, deadline_at = NULL, note = '', rejections = 0,
                              answer = 'The last contractor ran out of time.' FROM companies c
                             WHERE c.id = k.company_id AND k.build_job_id IS NULL AND k.status = 'accepted' AND k.deadline_at < now() RETURNING k.id, k.title, c.owner_xuid`;
  for (const k of overdue) await tell(env, sql, k.owner_xuid, "Contract open again", `Nobody finished "${k.title}" in time, so it's open again.`);
  const stale = await sql`SELECT k.*, c.name AS company, c.ticker, c.owner_xuid FROM bank_contracts k JOIN companies c ON c.id = k.company_id
                           WHERE k.status = 'open' AND k.created_at < now() - make_interval(days => ${CONTRACT_OPEN_DAYS}::int) LIMIT 20`;
  for (const k of stale) {
    if (await refund(env, sql, k, ["open"], "cancelled", "Nobody took it in time.")) await tell(env, sql, k.owner_xuid, "Contract closed", `Nobody took "${k.title}" in ${CONTRACT_OPEN_DAYS} days, so ${dollars(num(k.pay_cents))} went back to ${k.company}'s account.`);
  }
  // a company that closed: its open contracts go back to... nobody can pay them, so they're refunded to its account
  const gone = await sql`SELECT k.*, c.name AS company, c.ticker, c.owner_xuid FROM bank_contracts k JOIN companies c ON c.id = k.company_id
                          WHERE c.status <> 'active' AND k.status = 'open' LIMIT 20`;
  for (const k of gone) await refund(env, sql, k, ["open"], "cancelled", "The company closed.").catch(() => {});
}

export const routes = [
  ["GET", "/api/bank/contracts", list],
  ["POST", "/api/bank/contracts", post],
  ["POST", "/api/bank/contracts/:id/accept", accept],
  ["POST", "/api/bank/contracts/:id/submit", submit],
  ["POST", "/api/bank/contracts/:id/review", review],
  ["POST", "/api/bank/contracts/:id/cancel", cancel],
  ["POST", "/api/bank/contracts/:id/drop", drop],
  ["POST", "/api/bank/contracts/:id/decide", decide],
];
