// Mortgages: a bank pays for a plot or an apartment in game, and the buyer pays it back every week.
//
// How a purchase works (GalaxyLink plots.py / plotplus.py):
//   1. The game asks for the offer: POST /api/bank/mortgage/quote { price }.
//   2. The buyer picks a down payment and a term in game. The game takes the down payment from their balance, then
//      POST /api/bank/mortgage { price, down, weeks, plot, label, ref }: the bank lends the rest (from its own account;
//      Galaxy Bank lends new money from the server) and the game pays the seller the full price.
//   3. If the plot can't change hands after all, the game undoes it: POST /api/bank/mortgage/:id/cancel { ref }.
// Weekly payments come out of checking, then savings (mortgageCron). A missed week adds a late fee and lowers the
// score. After 3 missed weeks (or a week past the last one) the mortgage is in default and the bank takes the plot
// back: the game asks for the list (POST /api/plugin/bank/mortgages), takes the plot from the owner, lists it for sale
// for the bank, and reports it; the mortgage then closes as foreclosed. Selling the plot pays the bank.
// Only the game can open or cancel a mortgage (fromGame), so a mortgage always comes with a plot.
import { requireId } from "../lib/entity.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { dollars } from "./stocks.js";
import { fromGame } from "./bizgame.js";
import { start, num, amountOf, settings, scoreOf, playerAccounts, companyAccount, credit, tell, addEvent, payLoan } from "./bank.js";
import { lender } from "./banks.js";
import {
  MORTGAGE_WEEKS, MORTGAGE_MIN, MORTGAGE_MAX_OPEN, MORTGAGE_LIMIT_X, MORTGAGE_DOWN_BP, MORTGAGE_FORECLOSE_MISSED, LATE_FEE_BP,
  DEFAULT_AFTER_DAYS, mortgageQuote, mortgageDueByNow,
} from "../../public/js/bank-math.js";

const DAY = 864e5;

// What a player can borrow for a plot right now. blocked: why they can't (or null).
export async function mortgageOffer(sql, xuid) {
  const cfg = await settings(sql);
  const { score, band: b } = await scoreOf(sql, xuid);
  const downBp = MORTGAGE_DOWN_BP[b.name] ?? null;
  const [{ n, bad, owed }] = await sql`
    SELECT count(*) FILTER (WHERE kind = 'mortgage' AND status = 'active')::int AS n, count(*) FILTER (WHERE status = 'defaulted')::int AS bad,
           COALESCE(sum(total_cents + fees_cents - paid_cents) FILTER (WHERE kind = 'mortgage' AND status <> 'paid'), 0)::bigint AS owed
      FROM bank_loans WHERE xuid = ${xuid}`;
  const lend = await lender(sql, xuid, b);
  const limit = b.loan * MORTGAGE_LIMIT_X;
  const room = Math.max(0, Math.min(limit - num(owed), lend.available));
  const bankName = lend.bank ? lend.bank.name : "Galaxy Bank";
  let blocked = null;
  if (!cfg.loansOn) blocked = "The bank isn't lending right now.";
  else if (await requireId(sql, xuid, "get a mortgage").then(() => false, (e) => { blocked = e.message; return true; })) { /* blocked says why */ }
  else if (downBp == null) blocked = `Mortgages need a Fair credit score or better. Yours is ${score} (${b.name}).`;
  else if (bad) blocked = "You have a loan in default. Pay it off first.";
  else if (n >= MORTGAGE_MAX_OPEN) blocked = `You have ${MORTGAGE_MAX_OPEN} mortgages. Pay one off first.`;
  else if (lend.paused) blocked = `${bankName} isn't lending right now.`;
  else if (room < MORTGAGE_MIN) blocked = num(owed) + MORTGAGE_MIN > limit ? `You've reached your mortgage limit (${dollars(limit)} with a ${b.name} score).` : `${bankName} has no money to lend right now.`;
  return { score, band: b.name, downBp, rateBp: lend.rateBp, lender: bankName, weeks: MORTGAGE_WEEKS, min: MORTGAGE_MIN, max: Number.isFinite(room) ? room : limit, limit, owed: num(owed), open: n, blocked, lend };
}
// The smallest down payment for a price: the band's share, or more when the bank can't lend the rest.
const minDownFor = (o, price) => Math.min(price, Math.max(Math.ceil((price * (o.downBp || 0)) / 10_000), price - o.max));
const publicOffer = ({ lend, ...o }) => o;

// POST /api/bank/mortgage/quote { price }
export async function quote(request, env) {
  const { sql, who } = await start(request, env);
  const body = await readJson(request);
  const price = amountOf(body.price, "The price");
  const o = await mortgageOffer(sql, who.xuid);
  if (!o.blocked && price < MORTGAGE_MIN) o.blocked = `Mortgages are for ${dollars(MORTGAGE_MIN)} or more. Pay this one in cash.`;
  const minDown = minDownFor(o, price);
  if (!o.blocked && price - minDown < MORTGAGE_MIN) o.blocked = `With the down payment you'd need, the bank would lend less than ${dollars(MORTGAGE_MIN)}. Pay this one in cash.`;
  return json({ ok: true, offer: publicOffer(o), price, minDown, quotes: o.blocked ? [] : MORTGAGE_WEEKS.map((w) => mortgageQuote(price, minDown, w, o.rateBp)) });
}

// POST /api/bank/mortgage { price, down, weeks, plot, label, ref }   (from the game only)
export async function open(request, env) {
  if (!fromGame(request)) throw new HttpError(403, "Mortgages are taken out in game, when you buy a plot or an apartment.");
  const { sql, who } = await start(request, env, "mortgage");
  const body = await readJson(request);
  const ref = String(body.ref || "").slice(0, 64), plot = String(body.plot || "").slice(0, 64), label = String(body.label || "a plot").slice(0, 80);
  if (!ref || !plot) throw new HttpError(400, "Missing the plot.");
  const [again] = await sql`SELECT * FROM bank_loans WHERE ref = ${ref}`;
  if (again) {
    if (again.xuid !== who.xuid) throw new HttpError(409, "Try again.");
    return json({ ok: true, id: Number(again.id), principal: num(again.principal_cents), total: num(again.total_cents), weeks: again.term_days / 7, weekly: Math.ceil(num(again.total_cents) / (again.term_days / 7)) });
  }
  const price = amountOf(body.price, "The price", MORTGAGE_MIN);
  const weeks = Number(body.weeks);
  if (!MORTGAGE_WEEKS.includes(weeks)) throw new HttpError(400, `Pick ${MORTGAGE_WEEKS.join(", ")} weeks.`);
  const o = await mortgageOffer(sql, who.xuid);
  if (o.blocked) throw new HttpError(403, o.blocked);
  const minDown = minDownFor(o, price);
  const down = Math.round(Number(body.down));
  if (!(down >= minDown)) throw new HttpError(400, `The down payment has to be at least ${dollars(minDown)}.`);
  if (price - down < MORTGAGE_MIN) throw new HttpError(400, `The bank lends ${dollars(MORTGAGE_MIN)} or more. Pay the rest in cash instead.`);
  const q = mortgageQuote(price, down, weeks, o.rateBp);
  const lend = o.lend;
  let id;
  if (lend.bank) {
    // the bank pays from its own account, in one statement, so it never lends money it doesn't have
    const [r] = await sql`
      WITH d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${q.principal}::bigint WHERE id = ${Number(lend.account.id)}::bigint AND balance_cents >= ${q.principal}::bigint RETURNING id, balance_cents),
      l AS (INSERT INTO bank_loans (kind, xuid, name, principal_cents, interest_cents, total_cents, term_days, rate_bp, checked_at, bank_id, plot_id, plot_label, price_cents, down_cents, ref)
            SELECT 'mortgage', ${who.xuid}::text, ${who.name}::text, ${q.principal}::bigint, ${q.interest}::bigint, ${q.total}::bigint, ${weeks * 7}::int, ${q.rateBp}::int, now(), ${lend.bank.id}::bigint,
                   ${plot}::text, ${label}::text, ${price}::bigint, ${down}::bigint, ${ref}::text FROM d RETURNING id),
      t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT d.id, ${-q.principal}::bigint, d.balance_cents, 'loan out', ${`Mortgage to ${who.name} for ${label}`}::text || ' #' || l.id FROM d, l RETURNING 1)
      SELECT (SELECT id FROM l) AS id`;
    if (!r?.id) throw new HttpError(409, `${lend.bank.name} can't lend that much right now (it lends from its own money).`);
    id = Number(r.id);
  } else {
    const [l] = await sql`INSERT INTO bank_loans (kind, xuid, name, principal_cents, interest_cents, total_cents, term_days, rate_bp, checked_at, plot_id, plot_label, price_cents, down_cents, ref)
                           VALUES ('mortgage', ${who.xuid}, ${who.name}, ${q.principal}::bigint, ${q.interest}::bigint, ${q.total}::bigint, ${weeks * 7}::int, ${q.rateBp}::int, now(), ${plot}, ${label}, ${price}::bigint, ${down}::bigint, ${ref}) RETURNING id`;
    id = Number(l.id);
  }
  await tell(env, sql, who.xuid, "Mortgage approved", `${o.lender} paid ${dollars(q.principal)} toward ${label}. You'll pay ${dollars(q.weekly)} a week for ${weeks} weeks, taken from your checking (then savings).`);
  return json({ ok: true, id, principal: q.principal, total: q.total, weeks, weekly: q.weekly, lender: o.lender });
}

// POST /api/bank/mortgage/:id/cancel { ref }   (from the game only): the plot couldn't change hands, so undo the mortgage.
export async function cancel(request, env, ctx, url, params) {
  if (!fromGame(request)) throw new HttpError(403, "Only the game can cancel a mortgage.");
  const { sql, who } = await start(request, env);
  const body = await readJson(request);
  const [l] = await sql`DELETE FROM bank_loans WHERE id = ${Math.floor(Number(params.id) || 0)}::bigint AND kind = 'mortgage' AND xuid = ${who.xuid} AND ref = ${String(body.ref || "")}
                         AND paid_cents = 0 AND created_at > now() - interval '30 minutes' RETURNING *`;
  if (!l) throw new HttpError(404, "That mortgage can't be cancelled.");
  if (l.bank_id) {
    const acct = await companyAccount(sql, Number(l.bank_id));
    await credit(sql, acct.id, num(l.principal_cents), "loan cancelled", `Mortgage #${l.id} cancelled (the plot wasn't bought)`);
  }
  return json({ ok: true });
}

// The weekly payments (called by the bank's 5-minute job; each mortgage is looked at once a day).
export async function mortgageCron(env, sql) {
  const due = await sql`SELECT * FROM bank_loans WHERE kind = 'mortgage' AND status = 'active' AND (checked_at IS NULL OR checked_at < now() - interval '1 day') ORDER BY checked_at NULLS FIRST LIMIT 40`;
  for (const l of due) {
    const [claim] = await sql`UPDATE bank_loans SET checked_at = now() WHERE id = ${Number(l.id)} AND status = 'active' AND (checked_at IS NULL OR checked_at < now() - interval '1 day') RETURNING *`;
    if (!claim) continue;
    const weeks = l.term_days / 7;
    const ageDays = (Date.now() - new Date(l.created_at).getTime()) / DAY;
    const weeksIn = Math.min(weeks, Math.floor(ageDays / 7));
    const owed = num(l.total_cents) + num(l.fees_cents) - num(l.paid_cents);
    const want = Math.min(owed, Math.max(0, mortgageDueByNow(num(l.total_cents), weeks, ageDays) - num(l.paid_cents)) + (ageDays > l.term_days ? num(l.fees_cents) : 0));
    if (want <= 0) continue;
    let paid = 0;
    const a = await playerAccounts(sql, l.xuid);
    for (const src of [a.checking.id, a.savings.id]) {
      if (paid >= want) break;
      const [fresh] = await sql`SELECT * FROM bank_loans WHERE id = ${Number(l.id)}`;
      if (fresh.status === "paid") break;
      paid += await payLoan(env, sql, fresh, src, want - paid, `Weekly payment on mortgage #${l.id}`);
    }
    if (paid >= want) continue;
    const label = l.plot_label || "your plot";
    // a missed week counts once
    if (l.missed < weeksIn) {
      const fee = Math.max(100, Math.round((Math.ceil(num(l.total_cents) / weeks) * LATE_FEE_BP) / 10_000));
      const [m] = await sql`UPDATE bank_loans SET missed = missed + 1, fees_cents = fees_cents + ${fee}::bigint WHERE id = ${Number(l.id)} AND status = 'active' RETURNING missed`;
      if (m) {
        await addEvent(sql, l.xuid, "late", `Mortgage #${l.id}`);
        const left = MORTGAGE_FORECLOSE_MISSED - m.missed;
        if (left > 0) await tell(env, sql, l.xuid, "Missed mortgage payment", `Mortgage #${l.id} on ${label} is ${dollars(want - paid)} behind, and a ${dollars(fee)} late fee was added. Add money to your checking. ${left === 1 ? "One more missed week and the bank takes the plot back." : `After ${left} more missed weeks the bank takes the plot back.`}`);
        l.missed = m.missed;
      }
    }
    if (l.missed >= MORTGAGE_FORECLOSE_MISSED || ageDays > l.term_days + DEFAULT_AFTER_DAYS) {
      const [d] = await sql`UPDATE bank_loans SET status = 'defaulted' WHERE id = ${Number(l.id)} AND status = 'active' RETURNING id`;
      if (d) {
        await addEvent(sql, l.xuid, "default", `Mortgage #${l.id}`);
        await tell(env, sql, l.xuid, "Mortgage in default", `Mortgage #${l.id} is in default, so the bank is taking ${label} back. Pay it off now in #Bank to keep it.`);
      }
    }
  }
}

// POST /api/plugin/bank/mortgages { repossessed: [id, ...] } -> { mortgages: [...] }
// The game keeps this list: plots with a mortgage can't be sold, rented out or given up until it's paid, and plots
// whose mortgage is in default are taken back for the bank (then reported here as repossessed).
export async function plugin(request, env) {
  const { checkSecret } = await import("./plugin.js");
  await checkSecret(request, env);
  const sql = getDb(env);
  const body = await readJson(request, 65536);
  const ids = (Array.isArray(body.repossessed) ? body.repossessed : []).map((x) => Math.floor(Number(x) || 0)).filter((x) => x > 0).slice(0, 200);
  if (ids.length) {
    const closed = await sql`UPDATE bank_loans SET status = 'paid', foreclosed_at = now(), closed_at = now() WHERE id = ANY(${ids}::bigint[]) AND kind = 'mortgage' AND status = 'defaulted' RETURNING id, xuid, plot_label`;
    for (const c of closed) await tell(env, sql, c.xuid, "Plot taken back", `The bank took ${c.plot_label || "your plot"} back for mortgage #${c.id}. The rest of the mortgage is closed, but the default stays on your credit score.`);
  }
  const rows = await sql`SELECT l.id, l.xuid, l.name, l.plot_id, l.plot_label, l.status, l.bank_id, c.name AS bank_name,
                                GREATEST(0, l.total_cents + l.fees_cents - l.paid_cents)::bigint AS owed
                           FROM bank_loans l LEFT JOIN companies c ON c.id = l.bank_id
                          WHERE l.kind = 'mortgage' AND l.status IN ('active', 'defaulted') AND l.plot_id IS NOT NULL`;
  return json({ ok: true, mortgages: rows.map((r) => ({ id: Number(r.id), xuid: r.xuid, name: r.name, plot: r.plot_id, label: r.plot_label, owed: num(r.owed),
    foreclose: r.status === "defaulted", bank: r.bank_id ? Number(r.bank_id) : null, bankName: r.bank_name || "Galaxy Bank" })) });
}

export const routes = [
  ["POST", "/api/bank/mortgage/quote", quote],
  ["POST", "/api/bank/mortgage", open],
  ["POST", "/api/bank/mortgage/:id/cancel", cancel],
  ["POST", "/api/plugin/bank/mortgages", plugin],
];
