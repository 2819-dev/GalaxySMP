// Build jobs (construction companies): the numbers shared by the website (src/routes/construction.js) and the pages
// (public/biz/construction.js). Money is in cents.
export const BUILD_MIN = 5_000;             // $50
export const BUILD_MAX = 100_000_000;       // $1,000,000
export const BUILD_DAYS = [3, 7, 14, 30, 60];
export const MAX_STAGES = 6;                // a plan is paid in 1 to 6 stages
export const MIN_STAGE = 500;               // $5
export const MAX_OPEN_BUILDS = 5;           // open or running build jobs one client can have
export const MAX_BUILDS_AT_ONCE = 5;        // build jobs one company can be working on
export const BUILD_OPEN_DAYS = 30;          // an open job closes by itself after this
export const MAX_BUILD_PHOTOS = 4;
export const BUILDER_INDUSTRY = "building"; // companies in this industry are construction companies
export const PLACES = { plot: "A plot", public: "A public place in the city", other: "Somewhere else" };
export const STAGE_IDEAS = ["Foundation", "Walls and roof", "Inside and finish"];

// Splits a price evenly over n stages; the last one takes the odd cents.
export function splitPrice(cents, n) {
  const each = Math.floor(cents / n / 100) * 100 || Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? cents - each * (n - 1) : each));
}

// Why these stages can't be used with this price, or "" when they're fine.
export function stagesProblem(stages, price) {
  if (!Array.isArray(stages) || !stages.length) return "Add at least one stage.";
  if (stages.length > MAX_STAGES) return `A plan can have up to ${MAX_STAGES} stages.`;
  if (stages.some((s) => String(s?.name || "").trim().length < 2)) return "Give every stage a name.";
  if (stages.some((s) => !Number.isInteger(s.cents) || s.cents < MIN_STAGE)) return `Every stage pays at least $${MIN_STAGE / 100}.`;
  if (stages.reduce((a, s) => a + s.cents, 0) !== price) return "The stages have to add up to the price.";
  return "";
}
