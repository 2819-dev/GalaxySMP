// Galaxy Business industry: factories, the warehouse, wholesale, business licenses, permits, branches and franchises.
// Numbers shared by the website (src/routes/industry.js) and the pages (public/biz/industry.js). Money is in cents.

// ---------- business licenses (issued by the government: staff who manage the economy) ----------
// A license lasts LICENSE_DAYS and can be renewed (no new review) while it is active or up to 7 days after it ran out.
export const LICENSE_DAYS = 30;
export const RENEW_GRACE_DAYS = 7;
export const LICENSES = {
  factory: { name: "Factory", fee: 250_000, blurb: "Build factories and run production." },
  gas_station: { name: "Gas station", fee: 200_000, blurb: "Sell fuel at Fuel Pumps linked to this company." },
  insurance: { name: "Insurance", fee: 500_000, blurb: "Sell car insurance plans as this company." },
  restaurant: { name: "Restaurant", fee: 100_000, blurb: "Run a restaurant, café or food stall." },
  franchise: { name: "Franchising", fee: 300_000, blurb: "Let other players open franchises of this brand." },
  mall: { name: "Mall", fee: 250_000, blurb: "Rent out stores in a mall to other companies." },
  hotel: { name: "Hotel", fee: 150_000, blurb: "Run a hotel or resort with rooms for guests." },
  entertainment: { name: "Entertainment", fee: 150_000, blurb: "Run an arcade, theater, arena or theme park." },
};
export const LICENSE_KINDS = Object.keys(LICENSES);

// ---------- permits (one-off, for dates you choose, up to PERMIT_MAX_DAYS) ----------
export const PERMIT_MAX_DAYS = 30;
export const PERMIT_AHEAD_DAYS = 60;      // how far ahead a permit can start
export const PERMITS = {
  event: { name: "Event", fee: 25_000, blurb: "Host a public event: a party, a market day, a race or a show." },
  vendor: { name: "Street vendor", fee: 50_000, blurb: "Set up a Cash Register in a public city area, like a food cart.", register: true },
  popup: { name: "Pop-up store", fee: 40_000, blurb: "Run a small store with a Cash Register in a public area for a while.", register: true },
  market: { name: "Market day", fee: 60_000, blurb: "Hold a public market with stalls. Includes a Cash Register in a public area.", register: true },
  construction: { name: "Construction", fee: 30_000, blurb: "Build or expand something big in or next to a public place." },
  demolition: { name: "Demolition", fee: 30_000, blurb: "Take down a building in a public place." },
  street_closure: { name: "Street closure", fee: 25_000, blurb: "Close a street for a parade, a race or roadwork." },
  performance: { name: "Live show", fee: 20_000, blurb: "Put on a concert, a play or a show in public." },
  fireworks: { name: "Fireworks", fee: 15_000, blurb: "Set off fireworks in a public place." },
  filming: { name: "Filming", fee: 15_000, blurb: "Record a video or take photos on a set in a public place." },
  advertising: { name: "Advertising", fee: 20_000, blurb: "Put up a sign or billboard in a public place." },
  other: { name: "Other", fee: 10_000, blurb: "Anything else the government should approve." },
};
export const PERMIT_KINDS = Object.keys(PERMITS);
// permits that let the company's leads set up a Cash Register in a public area while they're in force
export const REGISTER_PERMITS = PERMIT_KINDS.filter((k) => PERMITS[k].register);

// ---------- factories ----------
export const FACTORY_PRICE = 1_000_000;     // $10,000 to build one (paid from the company's bank account to the government)
export const MAX_FACTORIES = 3;
export const MAX_QUEUE = 5;                 // orders waiting in one factory (the running one included)
export const MAX_BATCHES = 64;              // batches in one order
export const WORKER_TITLES = /factory|worker|operator|production/i;   // employees whose job title has one of these words speed production up
export const WORKER_BOOST = 0.15;           // +15% speed for each one
export const MAX_WORKERS = 4;               // up to +60%
export const MAX_ITEM_STOCK = 100_000;      // of one item in a company's warehouse
export const MAX_ITEM_KINDS = 60;           // different items in one warehouse
export const ITEM_RE = /^minecraft:[a-z0-9_]{2,48}$/;

// Recipes. Factories turn raw materials into goods with a better yield than crafting by hand and no fuel.
// in: [[item, count], ...] for ONE batch; out: [item, count]; secs: one batch at normal speed.
const m = (id) => `minecraft:${id}`;
export const RECIPES = [
  // Smelter
  { id: "iron", line: "Smelter", name: "Iron ingots", in: [[m("raw_iron"), 8]], out: [m("iron_ingot"), 9], secs: 40 },
  { id: "gold", line: "Smelter", name: "Gold ingots", in: [[m("raw_gold"), 8]], out: [m("gold_ingot"), 9], secs: 40 },
  { id: "copper", line: "Smelter", name: "Copper ingots", in: [[m("raw_copper"), 8]], out: [m("copper_ingot"), 9], secs: 40 },
  { id: "glass", line: "Smelter", name: "Glass", in: [[m("sand"), 8]], out: [m("glass"), 8], secs: 25 },
  { id: "stone", line: "Smelter", name: "Stone", in: [[m("cobblestone"), 8]], out: [m("stone"), 8], secs: 25 },
  { id: "brick", line: "Smelter", name: "Bricks", in: [[m("clay_ball"), 8]], out: [m("brick"), 8], secs: 25 },
  { id: "charcoal", line: "Smelter", name: "Charcoal", in: [[m("oak_log"), 8]], out: [m("charcoal"), 8], secs: 25 },
  // Sawmill
  { id: "oak_planks", line: "Sawmill", name: "Oak planks", in: [[m("oak_log"), 4]], out: [m("oak_planks"), 20], secs: 15 },
  { id: "spruce_planks", line: "Sawmill", name: "Spruce planks", in: [[m("spruce_log"), 4]], out: [m("spruce_planks"), 20], secs: 15 },
  { id: "birch_planks", line: "Sawmill", name: "Birch planks", in: [[m("birch_log"), 4]], out: [m("birch_planks"), 20], secs: 15 },
  { id: "dark_oak_planks", line: "Sawmill", name: "Dark oak planks", in: [[m("dark_oak_log"), 4]], out: [m("dark_oak_planks"), 20], secs: 15 },
  { id: "paper", line: "Sawmill", name: "Paper", in: [[m("sugar_cane"), 9]], out: [m("paper"), 12], secs: 20 },
  // Kitchen
  { id: "bread", line: "Kitchen", name: "Bread", in: [[m("wheat"), 6]], out: [m("bread"), 3], secs: 20 },
  { id: "cookie", line: "Kitchen", name: "Cookies", in: [[m("wheat"), 2], [m("cocoa_beans"), 1]], out: [m("cookie"), 10], secs: 20 },
  { id: "steak", line: "Kitchen", name: "Steak", in: [[m("beef"), 8]], out: [m("cooked_beef"), 8], secs: 30 },
  { id: "porkchop", line: "Kitchen", name: "Cooked porkchops", in: [[m("porkchop"), 8]], out: [m("cooked_porkchop"), 8], secs: 30 },
  { id: "chicken", line: "Kitchen", name: "Cooked chicken", in: [[m("chicken"), 8]], out: [m("cooked_chicken"), 8], secs: 30 },
  { id: "baked_potato", line: "Kitchen", name: "Baked potatoes", in: [[m("potato"), 8]], out: [m("baked_potato"), 8], secs: 25 },
  // Workshop
  { id: "glass_pane", line: "Workshop", name: "Glass panes", in: [[m("glass"), 6]], out: [m("glass_pane"), 20], secs: 20 },
  { id: "wool", line: "Workshop", name: "White wool", in: [[m("string"), 8]], out: [m("white_wool"), 3], secs: 20 },
  { id: "torch", line: "Workshop", name: "Torches", in: [[m("coal"), 2], [m("stick"), 2]], out: [m("torch"), 10], secs: 15 },
  { id: "rail", line: "Workshop", name: "Rails", in: [[m("iron_ingot"), 6], [m("stick"), 1]], out: [m("rail"), 20], secs: 45 },
];
export const RECIPE = Object.fromEntries(RECIPES.map((r) => [r.id, r]));

export const workersBoost = (workers) => Math.min(MAX_WORKERS, Math.max(0, Math.floor(workers || 0))) * WORKER_BOOST;
// seconds for `batches` of a recipe with this many factory workers
export function orderSecs(recipe, batches, workers = 0) {
  return Math.max(1, Math.ceil((recipe.secs * batches) / (1 + workersBoost(workers))));
}
export const prettyItem = (id) => String(id || "").replace(/^minecraft:/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

// ---------- wholesale ----------
export const MAX_LISTINGS = 10;             // open wholesale listings per company
export const MIN_UNIT = 1;                  // 1 cent
export const MAX_UNIT = 10_000_000;         // $100,000 for one item

// ---------- branches and franchises ----------
export const MAX_BRANCHES = 10;             // branches a company runs itself
export const MAX_FRANCHISES = 20;           // franchises of one brand
export const MAX_ROYALTY_BP = 2500;         // a brand takes at most 25% of a franchise's income
export const MAX_FRANCHISE_FEE = 5_000_000; // $50,000 one-time fee to open a franchise

// ---------- job application forms ----------
export const MAX_QUESTIONS = 3, MAX_QUESTION = 100, MAX_ANSWER = 200;
