// Malls in Galaxy Business: numbers and lists shared by the website (src/routes/mall.js) and the pages (public/biz/mall.js). Money is in cents.
export const RENT_DAYS = 7;                 // rent is taken once a week, in advance
export const MAX_RENT = 500_000;            // $5,000 a week for one store
export const RENT_NOTICE_DAYS = 7;          // a new rent starts at least this many days after the mall changes it
export const MAX_UNITS = 80;                // stores in one mall
export const MAX_BULK = 20;                 // stores added in one go
export const MIN_FLOOR = -3;
export const MAX_FLOOR = 20;
export const MAX_ANNOUNCE_DAY = 5;          // announcements a day, so tenants aren't spammed
export const MAX_OPEN_REQUESTS = 5;         // open requests one store can have
export const MAX_OPEN_APPS = 5;             // applications one company can have waiting

export const SIZES = { kiosk: "Kiosk", small: "Small", medium: "Medium", large: "Large", anchor: "Anchor store" };
export const CATEGORIES = { fashion: "Fashion", food: "Food and drinks", grocery: "Groceries", tools: "Tools and armor", blocks: "Building blocks", home: "Home and furniture", games: "Games and fun", services: "Services", other: "Other" };
// How a store is used: rented to a company through the website, run by the mall itself, given to a player without a company, or closed.
export const USES = { lease: "For rent", own: "Run by the mall", guest: "A player without a company", closed: "Closed" };
export const REQUEST_KINDS = { repair: "Repair", cleaning: "Cleaning", security: "Security", change: "Change to the store", other: "Something else" };

export const floorName = (n) => (Number(n) === 0 ? "Ground floor" : Number(n) < 0 ? `Basement ${-n}` : `Floor ${n}`);
// The unused part of a week that was already paid, given back when the mall ends a lease early.
export function unusedRent(rent, paidUntil, now = Date.now()) {
  const left = paidUntil ? new Date(paidUntil).getTime() - now : 0;
  return left > 0 ? Math.floor(rent * Math.min(1, left / (RENT_DAYS * 864e5))) : 0;
}
// "A1" + 3 more -> A1, A2, A3, A4. Without a number at the end, numbers are added after a space.
export function nextLabels(first, count) {
  const m = /^(.*?)(\d+)$/.exec(String(first).trim());
  if (!m) return count === 1 ? [String(first).trim()] : Array.from({ length: count }, (_, i) => `${String(first).trim()} ${i + 1}`);
  return Array.from({ length: count }, (_, i) => `${m[1]}${String(Number(m[2]) + i).padStart(m[2].length, "0")}`);
}
