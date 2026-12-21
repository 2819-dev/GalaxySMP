// Galaxy Bank: the rules in one place, shared by the website (src/routes/bank.js) and the #Bank page, so the numbers a
// player sees before they act are exactly the numbers the server uses. All money is in cents.

export const SCORE_MIN = 300;
export const SCORE_MAX = 850;
export const SCORE_START = 600;

// Credit score bands, best first. Each band sets what the bank offers.
//   loan      the biggest personal loan
//   rateBp    interest for a 7-day loan, in basis points (100 = 1%)
//   card      the Galaxy Card's credit limit
export const BANDS = [
  { min: 800, name: "Excellent", loan: 5_000_000, rateBp: 300, card: 1_500_000 },
  { min: 740, name: "Very good", loan: 3_000_000, rateBp: 500, card: 750_000 },
  { min: 670, name: "Good", loan: 1_500_000, rateBp: 700, card: 300_000 },
  { min: 580, name: "Fair", loan: 500_000, rateBp: 1000, card: 100_000 },
  { min: 0, name: "Poor", loan: 100_000, rateBp: 1500, card: 25_000 },
];
export const band = (score) => BANDS.find((b) => score >= b.min) || BANDS[BANDS.length - 1];

// What moves a score (points for each event; they fade to nothing over a year).
export const EVENT_POINTS = {
  loan_paid: 40,        // a loan paid off with no missed payments
  loan_paid_late: 10,   // paid off, but with missed payments on the way
  card_paid: 15,        // a card statement paid in full by its due date
  late: -30,            // a missed loan payment
  card_late: -35,       // a card statement whose minimum wasn't paid
  tax_late: -25,        // property tax past its due date
  default: -120,        // a loan that ran a week past its end without being paid
};
export const EVENT_NAMES = {
  loan_paid: "Loan paid off", loan_paid_late: "Loan paid off (with missed payments)", card_paid: "Card statement paid in full",
  late: "Missed loan payment", card_late: "Card minimum not paid", tax_late: "Property tax overdue", default: "Loan default",
};
const fade = (daysAgo) => Math.max(0, 1 - Math.max(0, daysAgo) / 365);

// The credit score from what the bank knows. Returns { score, band, parts } where parts explains it.
//   ageDays      days since the player opened their bank account
//   events       [{ kind, points, daysAgo }]
//   cardOwed / cardLimit
//   taxOverdue   property tax bills past due right now
//   savings      the savings balance (cents)
//   activeDays   days in the last 30 with money moving in the player's own accounts
export const SAVINGS_POINTS = [[25_000_000, 30], [5_000_000, 20], [1_000_000, 10], [100_000, 5]];   // [at least, points]
export const ACTIVE_POINTS_MAX = 20;
export function creditScore({ ageDays = 0, events = [], cardOwed = 0, cardLimit = 0, taxOverdue = 0, savings = 0, activeDays = 0 } = {}) {
  const parts = [];
  const age = Math.min(60, Math.floor(Math.max(0, ageDays)));
  parts.push({ label: "Account age", points: age });
  const save = (SAVINGS_POINTS.find(([min]) => savings >= min) || [0, 0])[1];
  parts.push({ label: "Savings", points: save });
  const active = Math.min(ACTIVE_POINTS_MAX, Math.max(0, Math.floor(activeDays)));
  parts.push({ label: "Regular banking", points: active });
  let history = 0;
  for (const e of events) history += Math.round(Number(e.points || 0) * fade(Number(e.daysAgo || 0)));
  parts.push({ label: "Payment history", points: history });
  let util = 0;
  if (cardLimit > 0) {
    const u = cardOwed / cardLimit;
    util = u <= 0.1 ? 25 : u <= 0.3 ? 15 : u > 0.8 ? -30 : u > 0.5 ? -10 : 0;
  }
  parts.push({ label: "Card use", points: util });
  const tax = taxOverdue > 0 ? -40 : 0;
  parts.push({ label: "Property tax", points: tax });
  const score = Math.max(SCORE_MIN, Math.min(SCORE_MAX, SCORE_START + age + save + active + history + util + tax));
  return { score, band: band(score), parts };
}

// ---------- loans ----------
export const LOAN_TERMS = [7, 14, 28];              // personal loans: days
export const BIZ_LOAN_TERMS = [14, 28, 56];         // business loans: days
export const LOAN_MIN = 10_000;                     // $100
export const BIZ_LOAN_CAP = 20_000_000;             // $200,000
export const BIZ_SALES_SHARE_BP = 2000;             // 20% of every sale into the company account pays the business loan
export const MAX_PERSONAL_LOANS = 2;
export const LATE_FEE_BP = 500;                     // 5% of a missed installment
export const DEFAULT_AFTER_DAYS = 7;                // a loan still unpaid 7 days after its last day is in default

// Interest for a loan: the band's 7-day rate, x1.5 for 14 days, x2 for 28 days (x3 for 56).
export function termFactor(days) {
  return days <= 7 ? 1 : days <= 14 ? 1.5 : days <= 28 ? 2 : 3;
}
export function loanQuote(principal, days, rateBp) {
  const p = Math.max(0, Math.round(principal));
  const interest = Math.round((p * rateBp * termFactor(days)) / 10_000);
  const total = p + interest;
  return { principal: p, interest, total, days, daily: Math.ceil(total / days), rateBp: Math.round(rateBp * termFactor(days)) };
}
// The biggest business loan: twice the Founder's personal limit plus half the company's income in the last 30 days.
export function bizLoanMax(score, income30) {
  return Math.min(BIZ_LOAN_CAP, band(score).loan * 2 + Math.floor(Math.max(0, income30) / 2));
}
// How much of a loan should be paid by now (day 1 is due a day after it was taken).
export function dueByNow(total, days, ageDays) {
  const d = Math.max(0, Math.min(days, Math.floor(ageDays)));
  return d >= days ? total : Math.min(total, Math.ceil(total / days) * d);
}

// ---------- mortgages ----------
// A mortgage pays for a plot or an apartment: the buyer pays a down payment, the bank pays the rest to the seller, and
// the buyer pays the bank back every week. The plot is the bank's security: miss 3 weekly payments (or run a week past
// the last one) and the bank takes the plot back and sells it.
export const MORTGAGE_WEEKS = [4, 8, 12];
export const MORTGAGE_MIN = 100_000;                // $1,000: smaller buys are paid in cash
export const MORTGAGE_MAX_OPEN = 3;                 // mortgages a player can have at once
export const MORTGAGE_LIMIT_X = 4;                  // all mortgages together: up to 4x the band's loan limit
export const MORTGAGE_FORECLOSE_MISSED = 3;         // weekly payments missed before the bank takes the plot back
// The smallest down payment for each band (basis points of the price). Poor scores can't get a mortgage.
export const MORTGAGE_DOWN_BP = { Excellent: 1000, "Very good": 1500, Good: 2000, Fair: 3000 };
// Interest: the bank's 7-day rate, x1 for 4 weeks, x1.5 for 8, x2 for 12 (a mortgage is secured, so cheaper than a loan).
export const mortgageFactor = (weeks) => (weeks <= 4 ? 1 : weeks <= 8 ? 1.5 : 2);
export function mortgageQuote(price, down, weeks, rateBp) {
  const p = Math.max(0, Math.round(price)), d = Math.max(0, Math.min(p, Math.round(down)));
  const principal = p - d;
  const r = Math.round(rateBp * mortgageFactor(weeks));
  const interest = Math.round((principal * r) / 10_000);
  const total = principal + interest;
  return { price: p, down: d, principal, interest, total, weeks, weekly: weeks ? Math.ceil(total / weeks) : total, rateBp: r };
}
// How much of a mortgage should be paid by now: one weekly payment at the end of each week.
export function mortgageDueByNow(total, weeks, ageDays) {
  const w = Math.max(0, Math.min(weeks, Math.floor(ageDays / 7)));
  return w >= weeks ? total : Math.min(total, Math.ceil(total / weeks) * w);
}

// ---------- the Galaxy Card ----------
export const CARD_STATEMENT_DAYS = 7;   // a statement every week
export const CARD_GRACE_DAYS = 3;       // then 3 days to pay it
export const CARD_INTEREST_BP = 300;    // 3% on what's left of a statement after its due date
export const CARD_LATE_FEE = 1_500;     // $15 when not even the minimum is paid
export const cardMinimum = (statement) => Math.min(statement, Math.max(1_000, Math.ceil(statement * 0.1)));
// What a card can spend right now: the checking balance, then the credit that's left.
export const cardAvailable = (checking, limit, owed) => Math.max(0, checking) + Math.max(0, limit - owed);

// ---------- savings ----------
export const SAVINGS_WEEKLY_BP = 50;       // 0.5% a week, paid daily
export const SAVINGS_INTEREST_CAP = 2_000_000;   // interest only on the first $20,000

export const savingsDaily = (balance, weeklyBp = SAVINGS_WEEKLY_BP) =>
  Math.floor((Math.min(Math.max(0, balance), SAVINGS_INTEREST_CAP) * weeklyBp) / 10_000 / 7);

// ---------- property tax ----------
export const TAX_DEFAULTS = { on: true, freeArea: 1024, ratePerBlock: 10 };   // 32x32 blocks free, then $0.10 per block a week
export function plotTax(area, { freeArea = TAX_DEFAULTS.freeArea, ratePerBlock = TAX_DEFAULTS.ratePerBlock } = {}) {
  return Math.max(0, Math.round(area) - freeArea) * ratePerBlock;
}
export const plotArea = (p) => (Math.abs(Number(p.x2) - Number(p.x1)) + 1) * (Math.abs(Number(p.z2) - Number(p.z1)) + 1);
export const TAX_DUE_DAYS = 7;

// ---------- contracts ----------
export const CONTRACT_MIN = 1_000;          // $10
export const CONTRACT_MAX = 100_000_000;    // $1,000,000
export const CONTRACT_DAYS = [1, 3, 7, 14, 30];
export const CONTRACT_REVIEW_DAYS = 5;      // the company has 5 days to answer a finished contract, then it pays itself
export const CONTRACT_OPEN_DAYS = 30;
export const MAX_OPEN_CONTRACTS = 10;

// ---------- profit sharing ----------
export const PROFIT_SHARE_MAX_BP = 5000;    // a company can share up to 50% of its weekly income with shareholders

// ---------- banks, card networks and the government ----------
// Only the server owner founds these (they can hand one to another player afterwards). Players pick the bank that
// holds their checking and savings; until they pick one they're with Galaxy Bank, the server's own basic bank.
export const INSTITUTIONS = { bank: "Bank", network: "Card network", government: "Government" };
export const ATM_FEE_MAX = 500;               // a bank charges other banks' customers up to $5 at its ATMs
export const NETWORK_FEE_MAX_BP = 100;        // a card network takes up to 1% of every purchase, from the bank that issued the card
export const LOAN_RATE_PCT = [50, 200];       // a bank lends at 50% to 200% of the usual rate for a score
export const SAVINGS_BP_MAX = 150;            // a bank's savings rate: up to 1.5% a week
export const PRODUCT_FEE_MAX = 10_000;        // a card's weekly fee: up to $100
export const CASHBACK_MAX_BP = 500;           // up to 5% back on purchases, paid by the bank
export const LIMIT_PCT = [25, 300];           // a credit card's limit: 25% to 300% of the score's usual card limit
export const MAX_CARDS = 6;                   // cards one player can hold at once
export const MAX_PRODUCTS = 12;               // card types one bank can offer

// Card types. Each says where a purchase is paid from.
export const CARD_KINDS = {
  combo: { name: "Bank Card", from: "Checking first, then a credit line" },
  debit: { name: "Debit", from: "Your checking account" },
  credit: { name: "Credit", from: "A credit line you pay off each week" },
  charge: { name: "Charge", from: "A high spending line, paid in full every week" },
  prepaid: { name: "Prepaid", from: "Money you load onto the card" },
  business: { name: "Business", from: "A company account you run" },
};
// What a card can spend right now.
export function cardSpend(kind, { checking = 0, limit = 0, owed = 0, balance = 0, company = 0 } = {}) {
  const credit = Math.max(0, limit - owed);
  if (kind === "debit") return Math.max(0, checking);
  if (kind === "credit" || kind === "charge") return credit;
  if (kind === "prepaid") return Math.max(0, balance);
  if (kind === "business") return Math.max(0, company);
  return Math.max(0, checking) + credit;   // combo
}
export const hasCredit = (kind) => kind === "combo" || kind === "credit" || kind === "charge";
// A charge card (like a black card) has no interest, but its statement must be paid in full: if it isn't, a late fee
// of 5% of what's left (at least $25) is added and the card is frozen until it's paid.
export const CHARGE_LATE_BP = 500;
export const CHARGE_LATE_MIN = 2_500;
export const PRODUCT_KINDS = ["debit", "credit", "charge", "prepaid", "business"];
// A holder can cap what a card spends in a day (up to $1,000,000).
export const DAILY_LIMIT_MAX = 100_000_000;

// ---------- standing orders ----------
export const STANDING_DAYS = [1, 7, 14, 30];
export const MAX_STANDING = 10;
export const STANDING_FAILS = 3;              // stops after 3 payments in a row that couldn't be made

// ---------- deposit limits by rank ----------
// How much a player can deposit at a time goes up with their rank. Ranks and Galaxy+ / Pro+ share one priority
// scale (lower = higher rank); the Control Panel can set an exact amount per rank, Galaxy+, Pro+ and everyone else.
export const DEPOSIT_BASE = 10_000_000;            // $100,000 at a time for everyone
export const DEPOSIT_LADDER = [                    // [highest priority number, cents]
  [5, 1_000_000_000],                              // owner ranks: $10,000,000
  [15, 500_000_000],                               // staff: $5,000,000
  [25, 100_000_000],                               // trusted ranks: $1,000,000
  [50, 50_000_000],                                // Pro+ and ranks like it: $500,000
  [60, 25_000_000],                                // Galaxy+: $250,000
];
export const depositForPriority = (priority) => (DEPOSIT_LADDER.find(([p]) => Number(priority) <= p) || [0, DEPOSIT_BASE])[1];
