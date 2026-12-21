// Malls in Galaxy Business: numbers and lists shared by the website (src/routes/mall.js) and the pages (public/biz/mall.js). Money is in cents.
export const RENT_DAYS = 7;                 // rent is taken once a week, in advance
export const MAX_RENT = 500_000;            // $5,000 a week for one store
export const RENT_NOTICE_DAYS = 7;          // a new rent starts at least this many days after the mall changes it
export const MAX_UNITS = 300;               // stores in one mall
export const MAX_BULK = 40;                 // stores added to one level in one go
export const MAX_BUILDINGS = 12;            // buildings in one mall
export const MAX_LEVELS = 20;               // levels in one building
export const MAX_BASEMENTS = 3;
export const MAX_ANNOUNCE_DAY = 5;          // announcements a day, so tenants aren't spammed
export const MAX_OPEN_REQUESTS = 5;         // open requests one store can have
export const MAX_OPEN_APPS = 5;             // applications one company can have waiting

export const SIZES = { kiosk: "Kiosk", small: "Small", medium: "Medium", large: "Large", anchor: "Anchor store" };
export const CATEGORIES = { fashion: "Fashion", food: "Food and drinks", grocery: "Groceries", tools: "Tools and armor", blocks: "Building blocks", home: "Home and furniture", games: "Games and fun", services: "Services", other: "Other" };
// How a store is used: rented to a company through the website, run by the mall itself, given to a player without a company, or closed.
export const USES = { lease: "For rent", own: "Run by the mall", guest: "A player without a company", closed: "Closed" };
export const REQUEST_KINDS = { repair: "Repair", cleaning: "Cleaning", security: "Security", change: "Change to the store", other: "Something else" };

export const floorName = (n) => (Number(n) < 0 ? `Basement ${-n}` : `Level ${n}`);
// The levels of a building, from the lowest basement up: [-1, 1, 2, 3] for 3 levels and 1 basement. There is no level 0.
export const levelsOf = (b) => [...Array.from({ length: b.basements || 0 }, (_, i) => i - b.basements), ...Array.from({ length: b.levels }, (_, i) => i + 1)];
// Store numbers a mall gives by itself: building, level, then two digits (B2-301 is the first store on level 3 of B2, B2-L101 on
// basement 1). Skips the numbers in `used`.
export function storeNumbers(building, level, count, used = []) {
  const taken = new Set([...used].map((x) => String(x).toLowerCase())), out = [];
  for (let i = 1; out.length < count; i++) {
    const n = `${building}-${level < 0 ? `L${-level}` : level}${String(i).padStart(2, "0")}`;
    if (!taken.has(n.toLowerCase())) out.push(n);
  }
  return out;
}
// The unused part of a week that was already paid, given back when the mall ends a lease early.
export function unusedRent(rent, paidUntil, now = Date.now()) {
  const left = paidUntil ? new Date(paidUntil).getTime() - now : 0;
  return left > 0 ? Math.floor(rent * Math.min(1, left / (RENT_DAYS * 864e5))) : 0;
}
