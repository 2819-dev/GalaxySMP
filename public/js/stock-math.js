// Stock market maths, shared by the website (previews) and the server (the real trade).
// Every company is a pool of cash (reserve) and unsold shares. The price is reserve / pool shares, and every
// buy or sell moves it along a constant-product curve, so there is always someone to trade with, the pool can
// never run out of money, and nobody can mint cash: you only gain what other traders lose (minus the fee).
// Money is whole cents; shares are whole numbers. Rounding always favours the pool.
export const TOTAL_SHARES = 1000;      // shares in every company
export const FOUNDER_SHARES = 600;     // the founder keeps these; the other 400 start in the pool
export const POOL_START = TOTAL_SHARES - FOUNDER_SHARES;
export const MIN_POOL = 20;            // the pool never sells its last shares
export const FOUNDER_MIN_KEEP = 300;   // the founder must always keep 30% of the company
export const FOUNDER_LOCK_DAYS = 3;    // ...and can't sell anything for the first days
export const SEED_MIN = 40_000;        // $400
export const SEED_MAX = 5_000_000;     // $50,000
export const FEE = 0.02;               // 2% each way: 1% goes to the company's founder, 1% leaves the economy
export const OWNER_CUT = 0.01;
export const MAX_PER_TRADE = 100;
export const MAX_COMPANIES_PER_PLAYER = 2;

export const spot = (reserve, pool) => (pool > 0 ? reserve / pool : 0);   // cents per share

export function maxBuy(pool) {
  return Math.max(0, Math.min(MAX_PER_TRADE, Math.floor(pool * 0.25), pool - MIN_POOL));
}

// Buying k shares: { cost (to the pool), fee, total (what the buyer pays), ownerCut, reserve, pool, price }
export function quoteBuy(reserve, pool, k) {
  k = Math.floor(k);
  if (!(k >= 1) || k > maxBuy(pool)) return null;
  const cost = Math.ceil((reserve * k) / (pool - k));
  const fee = Math.ceil(cost * FEE);
  return { shares: k, cost, fee, total: cost + fee, ownerCut: Math.floor(cost * OWNER_CUT), reserve: reserve + cost, pool: pool - k, price: spot(reserve + cost, pool - k) };
}

// Selling k shares: { gross (from the pool), fee, net (what the seller gets), ownerCut, reserve, pool, price }
export function quoteSell(reserve, pool, k) {
  k = Math.floor(k);
  if (!(k >= 1) || k > MAX_PER_TRADE * 10) return null;
  const gross = Math.floor((reserve * k) / (pool + k));
  const fee = Math.ceil(gross * FEE);
  return { shares: k, gross, fee, net: gross - fee, ownerCut: Math.floor(gross * OWNER_CUT), reserve: reserve - gross, pool: pool + k, price: spot(reserve - gross, pool + k) };
}

// Valid ticker: 3 to 5 capital letters.
export const TICKER_RE = /^[A-Z]{3,5}$/;

// Filing fees (money paid to the "state": it leaves the economy).
export const FILING_MIN = 5_000;        // $50
export const FILING_RATE = 0.02;        // 2% of the starting money
export const FILING_MAX = 200_000;      // $2,000
export const RENAME_FEE = 50_000;       // $500
export const VISIBILITY_FEE = 10_000;   // $100 to switch between public and private
export const filingFee = (seed) => Math.min(FILING_MAX, Math.max(FILING_MIN, Math.round(seed * FILING_RATE)));
export const INDUSTRIES = [["other", "Other"], ["mining", "Mining"], ["farming", "Farming"], ["building", "Building"], ["retail", "Retail"], ["food", "Food and restaurants"], ["tech", "Technology"], ["gaming", "Gaming"], ["finance", "Finance"],
  ["mall", "Mall"], ["factory", "Manufacturing"], ["hotel", "Hotels"], ["entertainment", "Entertainment"], ["fuel", "Gas stations"], ["insurance", "Insurance"]];
export const MAX_EMPLOYEES = 10;
export const MAX_INVITES = 50;
export const MAX_WAGE = 500_000;        // $5,000 per payday and employee

// BIZ plans follow the player's Galaxy plan: Free = BIZ, Galaxy+ = BIZ+, Galaxy Pro+ = BIZ Pro+ (the server owner counts as BIZ Pro+).
export const BIZ_TIERS = {
  free: { name: "BIZ", employees: 10, products: 20, listings: 3, jobs: 5, invoiceMax: 500_000, invoiceFee: 0.01, news: 30, brand: false, contact: false, analytics: false, featured: false },
  plus: { name: "BIZ+", employees: 20, products: 50, listings: 6, jobs: 10, invoiceMax: 1_500_000, invoiceFee: 0.005, news: 60, brand: true, contact: true, analytics: false, featured: false },
  pro:  { name: "BIZ Pro+", employees: 40, products: 100, listings: 12, jobs: 20, invoiceMax: 5_000_000, invoiceFee: 0, news: 120, brand: true, contact: true, analytics: true, featured: true },
};
export const BIZ_COVERS = ["slate", "indigo", "emerald", "rose", "amber", "sky", "violet", "graphite"];

// ---- Share splits and buybacks (Galaxy Business > Investor tools) ----
// A split multiplies every share count by N and divides the price by N. A company remembers its total split factor as
// `share_scale`; the share-count limits above (per-trade cap, the pool's last shares, the founder's 30%) grow with it, so
// they keep meaning the same part of the company. Scale 1 is an ordinary company: these behave exactly like the ones above.
export const SPLIT_FACTORS = [2, 3, 5];
export const SPLIT_COOLDOWN_DAYS = 30;
export const SPLIT_MIN_PRICE = 2_000;          // $20 a share (in cents) before a split is allowed
export const MAX_SHARE_SCALE = 125;            // 5 x 5 x 5: keeps share counts small
export const BUYBACK_WEEKLY = 0.05;            // at most 5% of all shares can be bought back and retired per 7 days
export const DIVIDEND_POLICY_DAYS = 7;
export const MAX_DIVIDEND_PER_SHARE = 100_000; // cents, the same limit a single dividend has

export const maxBuyAt = (pool, scale = 1) => Math.max(0, Math.min(MAX_PER_TRADE * scale, Math.floor(pool * 0.25), pool - MIN_POOL * scale));
export const founderMinKeepAt = (scale = 1) => FOUNDER_MIN_KEEP * scale;

// Same as quoteBuy / quoteSell, with the limits of a company that has split `scale` times over.
export function quoteBuyAt(reserve, pool, k, scale = 1) {
  k = Math.floor(k);
  if (!(k >= 1) || k > maxBuyAt(pool, scale)) return null;
  const cost = Math.ceil((reserve * k) / (pool - k));
  const fee = Math.ceil(cost * FEE);
  return { shares: k, cost, fee, total: cost + fee, ownerCut: Math.floor(cost * OWNER_CUT), reserve: reserve + cost, pool: pool - k, price: spot(reserve + cost, pool - k) };
}
export function quoteSellAt(reserve, pool, k, scale = 1) {
  k = Math.floor(k);
  if (!(k >= 1) || k > MAX_PER_TRADE * 10 * scale) return null;
  const gross = Math.floor((reserve * k) / (pool + k));
  const fee = Math.ceil(gross * FEE);
  return { shares: k, gross, fee, net: gross - fee, ownerCut: Math.floor(gross * OWNER_CUT), reserve: reserve - gross, pool: pool + k, price: spot(reserve - gross, pool + k) };
}

// What a split does: { factor, total, pool, scale, price, founderMinKeep } after it. Nobody's value changes.
export function previewSplit(c, factor) {
  const f = Math.floor(factor);
  if (!SPLIT_FACTORS.includes(f)) return null;
  const scale = (c.scale || 1) * f;
  return { factor: f, scale, total: c.total * f, pool: c.pool * f, reserve: c.reserve, price: spot(c.reserve, c.pool * f), priceBefore: spot(c.reserve, c.pool), founderMinKeep: founderMinKeepAt(scale), maxBuy: maxBuyAt(c.pool * f, scale) };
}

// How many shares the founder may still buy back and retire this week.
export const buybackAllowance = (total, usedThisWeek) => Math.max(0, Math.floor(total * BUYBACK_WEEKLY) - usedThisWeek);
