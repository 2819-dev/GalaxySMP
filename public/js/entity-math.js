// Kinds of companies and what they file with the government, like in the US. Shared by the website and the server
// (src/routes/registry.js). EVERY formation, report, tax and ID fee lives here: change a number here and it changes everywhere
// (the game asks the website for them). Money is whole cents.
const DAY = 864e5;

export const ENTITIES = {
  sole: {
    name: "Sole proprietorship", short: "Sole prop.", who: "One person, just starting out",
    about: "You and the business are the same person. It starts right away, with no approval, but it stays small.",
    form: 10_000, report: 5_000, approval: false,
    can: ["Starts right away", "Sell products and take payments", "Up to 2 employees"],
    cant: ["One per player", "No Co-Founders or shareholders", "No factories, wholesale, franchises or business loans"],
    limits: { employees: 2, products: 5, jobs: 1 },
  },
  llc: {
    name: "Limited liability company (LLC)", short: "LLC", who: "Most businesses",
    about: "A real company with its own members. The government approves it before it opens.",
    form: 100_000, report: 15_000, approval: true,
    can: ["Co-Founders, and members you invite to own a share", "All of your plan's employees and products", "Factories, wholesale, franchises and business loans"],
    cant: ["Its shares aren't sold to the public"],
  },
  corp: {
    name: "Corporation", short: "Corp.", who: "Big companies that want investors",
    about: "A company with shareholders. It's the only kind that can be on the stock market. The government approves it before it opens.",
    form: 500_000, report: 50_000, approval: true,
    can: ["Everything an LLC can do", "Sell shares to anyone on the stock market"],
    cant: ["The highest fees"],
  },
};
export const ENTITY_KEYS = Object.keys(ENTITIES);
export const entityOf = (k) => ENTITIES[k] || null;

export const ID_FEE = 2_500;                // an ID card at the DMV
export const PERIOD_DAYS = 30;              // a "year" for companies: one report and one tax return
export const EARLY_DAYS = 10;               // how early they can be filed
export const LATE_DAYS = 7;                 // this late: the late fee
export const STOP_DAYS = 14;                // this late: the company can't sell until it files
export const LATE_FEE = 0.25;               // a quarter of the fee (or of the tax)...
export const LATE_FEE_MIN = 2_500;          // ...and at least $25
export const TAX_RATE_BP = 500;             // income tax: 5% of the profit...
export const TAX_FREE = 100_000;            // ...after the first $1,000
export const MAX_OPEN_FILINGS = 3;          // per player, waiting for approval

// The plan's limits (BIZ_TIERS), made smaller when the kind of company says so.
export function entityLimits(entity, tier) {
  const L = ENTITIES[entity]?.limits;
  if (!L) return tier;
  const out = { ...tier };
  for (const [k, v] of Object.entries(L)) out[k] = Math.min(out[k] ?? v, v);
  return out;
}

// Where a filing stands: "ok" (nothing to do yet), "open" (can be filed), "due" (past its date), "late" (late fee), "stopped" (sales stop)
export function filingState(dueAt, now = Date.now()) {
  if (!dueAt) return "ok";
  const late = now - new Date(dueAt).getTime();
  if (late >= STOP_DAYS * DAY) return "stopped";
  if (late >= LATE_DAYS * DAY) return "late";
  if (late >= 0) return "due";
  return late >= -EARLY_DAYS * DAY ? "open" : "ok";
}
export const lateFee = (cents, state) => (state === "late" || state === "stopped" ? Math.max(LATE_FEE_MIN, Math.round(cents * LATE_FEE)) : 0);
// The next due date after filing: 30 days after the last one, or after today when it was late.
export const nextDue = (dueAt, now = Date.now()) => new Date(Math.max(new Date(dueAt).getTime(), now) + PERIOD_DAYS * DAY);

export function incomeTax(incomeCents, expenseCents) {
  const profit = Math.max(0, Math.round(incomeCents) - Math.round(expenseCents));
  const taxable = Math.max(0, profit - TAX_FREE);
  return { profit, taxable, tax: Math.floor((taxable * TAX_RATE_BP) / 10_000) };
}
export const filingNumber = (entity, id) => `${{ sole: "SP", llc: "LLC", corp: "INC" }[entity] || "CO"}-${String(id).padStart(5, "0")}`;
