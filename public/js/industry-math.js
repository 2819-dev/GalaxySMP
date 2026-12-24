// Galaxy Business industry: factories, the warehouse, wholesale, business licenses, permits, branches and franchises.
// Numbers shared by the website (src/routes/industry.js) and the pages (public/biz/industry.js). Money is in cents.

// ---------- business licenses (issued by the government: staff who manage the economy) ----------
// The owner approves every license and every renewal. A license lasts LICENSE_DAYS; a renewal can be asked for in the last RENEW_DAYS, while it is active or up to 7 days after it ran out.
export const LICENSE_DAYS = 30;
export const RENEW_GRACE_DAYS = 7;
export const RENEW_DAYS = 10;
export const LICENSES = {
  factory: { name: "Factory", fee: 75_000, blurb: "Build factories and run production." },
  gas_station: { name: "Gas station", fee: 60_000, blurb: "Sell fuel at Fuel Pumps linked to this company." },
  insurance: { name: "Insurance", fee: 150_000, blurb: "Sell car insurance plans as this company." },
  restaurant: { name: "Restaurant", fee: 30_000, blurb: "Run a restaurant, café or food stall." },
  franchise: { name: "Franchising", fee: 100_000, blurb: "Let other players open franchises of this brand." },
  mall: { name: "Mall", fee: 250_000, blurb: "Run a mall: its buildings, levels and stores, and rent to other companies." },
  hotel: { name: "Hotel", fee: 150_000, blurb: "Run a hotel or resort. Guests can only check in at your Front Desk in the game with this license." },
  entertainment: { name: "Entertainment", fee: 150_000, blurb: "Run an arcade, theater, arena or theme park." },
};
export const LICENSE_KINDS = Object.keys(LICENSES);

// ---------- what a company manages, by its industry (the management card in the HQ) ----------
// license: the license its tools are locked behind. tools: [name, what it's for, workspace tab, number to show (from src/routes/bizmanage.js)].
export const INDUSTRY_TOOLS = {
  mall: { title: "Mall management", license: "mall", tools: [["Buildings and stores", "Levels, stores, rent and applications", "mall", "stores"], ["Your stores' requests", "Repairs, cleaning and changes", "mall", "requests"], ["Mall team", "Mall Manager, Leasing Agent and Mall Operations", "team", "team"]] },
  food: { title: "Restaurant management", license: "restaurant", tools: [["Menu and orders", "Dishes, prices and orders", "store", "products"], ["Kitchen and staff", "Roles, schedule and pay", "team", "team"], ["Ingredients", "Buy and store goods", "goods", "listings"], ["Locations", "More restaurants and mall stores", "locations", "branches"]] },
  factory: { title: "Factory management", license: "factory", tools: [["Factories and warehouse", "Production, stock and orders", "goods", "factories"], ["Wholesale", "Sell what you make to companies", "goods", "listings"], ["Workers", "Roles, schedule and pay", "team", "team"]] },
  hotel: { title: "Hotel management", license: "hotel", tools: [["Extras", "Things you sell besides rooms. Rooms are run at the Front Desk in the game", "store", "products"], ["Hotel staff", "Receptionists and Housekeepers: job titles, schedule and pay", "team", "team"], ["Locations", "Your other hotels", "locations", "branches"]] },
  entertainment: { title: "Venue management", license: "entertainment", tools: [["Tickets and orders", "What you sell, and orders", "store", "products"], ["Shows and permits", "Live show, event and fireworks permits", "licenses", "permits"], ["Crew", "Roles, schedule and pay", "team", "team"], ["Venues", "Your other places", "locations", "branches"]] },
  fuel: { title: "Gas station management", license: "gas_station", tools: [["Stations", "Every place you run", "locations", "branches"], ["Shop and orders", "Snacks and supplies you sell", "store", "products"], ["Staff", "Roles, schedule and pay", "team", "team"]] },
  insurance: { title: "Insurance management", license: "insurance", tools: [["Money and invoices", "What came in and what's owed", "money", ""], ["Agents", "Roles, schedule and pay", "team", "team"], ["Offices", "Your other places", "locations", "branches"]] },
  retail: { title: "Store management", tools: [["Products and orders", "Prices, coupons and orders", "store", "products"], ["Stock", "Warehouse and wholesale", "goods", "listings"], ["Store staff", "Roles, schedule and pay", "team", "team"], ["Locations", "Branches and mall stores you rent", "locations", "branches"]] },
  farming: { title: "Farm management", tools: [["Harvest and stock", "Warehouse and wholesale", "goods", "listings"], ["Farm shop", "Products and orders", "store", "products"], ["Farmhands", "Roles, schedule and pay", "team", "team"]] },
  mining: { title: "Mine management", tools: [["Ore and stock", "Warehouse and wholesale", "goods", "listings"], ["Miners", "Roles, schedule and pay", "team", "team"], ["Mines", "Your other places", "locations", "branches"]] },
  building: { title: "Construction management", tools: [["Build jobs", "Send plans, finish stages, get paid", "builds", "builds"], ["Building permits", "Construction, demolition and street closures", "licenses", "permits"], ["Projects", "Tasks and planning", "tools", "tasks"], ["Invoices", "Bill your customers", "money", ""], ["Builders", "Roles, schedule and pay", "team", "team"]] },
  tech: { title: "Tech management", tools: [["Products and orders", "What you sell", "store", "products"], ["Projects", "Tasks and planning", "tools", "tasks"], ["Team", "Roles, schedule and pay", "team", "team"]] },
  gaming: { title: "Game studio management", tools: [["Games and orders", "What you sell", "store", "products"], ["Events and permits", "Host a public event", "licenses", "permits"], ["Team", "Roles, schedule and pay", "team", "team"]] },
  finance: { title: "Finance management", tools: [["Money and invoices", "What came in and what's owed", "money", ""], ["Investors", "Shares and dividends", "invest", ""], ["Team", "Roles, schedule and pay", "team", "team"]] },
};

// ---------- permits (one-off, for dates you choose, up to PERMIT_MAX_DAYS) ----------
export const PERMIT_MAX_DAYS = 30;
export const PERMIT_AHEAD_DAYS = 60;      // how far ahead a permit can start
export const PERMITS = {
  event: { name: "Event", fee: 7_500, blurb: "Host a public event: a party, a market day, a race or a show." },
  vendor: { name: "Street vendor", fee: 15_000, blurb: "Set up a Cash Register in a public city area, like a food cart.", register: true },
  popup: { name: "Pop-up store", fee: 40_000, blurb: "Run a small store with a Cash Register in a public area for a while.", register: true },
  market: { name: "Market day", fee: 60_000, blurb: "Hold a public market with stalls. Includes a Cash Register in a public area.", register: true },
  construction: { name: "Construction", fee: 30_000, blurb: "Build or expand something big in or next to a public place." },
  demolition: { name: "Demolition", fee: 30_000, blurb: "Take down a building in a public place." },
  street_closure: { name: "Street closure", fee: 25_000, blurb: "Close a street for a parade, a race or roadwork." },
  performance: { name: "Live show", fee: 20_000, blurb: "Put on a concert, a play or a show in public." },
  fireworks: { name: "Fireworks", fee: 15_000, blurb: "Set off fireworks in a public place." },
  filming: { name: "Filming", fee: 15_000, blurb: "Record a video or take photos on a set in a public place." },
  advertising: { name: "Advertising", fee: 5_000, blurb: "Put up a sign or billboard in a public place." },
  other: { name: "Other", fee: 2_500, blurb: "Anything else the government should approve." },
};
export const PERMIT_KINDS = Object.keys(PERMITS);
// permits that let the company's leads set up a Cash Register in a public area while they're in force
export const REGISTER_PERMITS = PERMIT_KINDS.filter((k) => PERMITS[k].register);

// ---------- factories ----------
export const FACTORY_PRICE = 250_000;       // $2,500 to build one (paid from the company's bank account to the government)
export const MAX_FACTORIES = 3;
export const MAX_QUEUE = 5;                 // orders waiting in one factory (the running one included)
export const MAX_BATCHES = 64;              // batches in one order
export const WORKER_TITLES = /factory|worker|operator|production/i;   // employees whose job title has one of these words speed production up
export const WORKER_BOOST = 0.15;           // +15% speed for each one
export const MAX_WORKERS = 4;               // up to +60%
export const MAX_ITEM_STOCK = 100_000;      // of one item in a company's warehouse
export const MAX_ITEM_KINDS = 60;           // different items in one warehouse
// GalaxySMP food a warehouse takes: ingredients, drinks and dishes (the game's lists: groceries.py and restaurants.py).
export const GROCERIES = ["flour", "pizza_dough", "pizza_sauce", "cheese", "pepperoni", "sausage", "bun", "pasta", "tortilla",
  "crafty_cola", "berry_soda", "citrus_soda", "root_beer", "apple_juice", "milkshake",
  "burger", "pizza_slice", "pepperoni_pizza_slice", "veggie_pizza_slice", "hot_dog", "grilled_cheese", "donut", "spaghetti", "taco", "sushi",
  "fries", "salad", "pancakes", "fried_chicken", "ice_cream", "hot_cocoa", "steak_dinner"];
// Pet Supplies (the game's petcare.py): no crafting recipe, so factories make them and stores sell them.
export const PET_SUPPLIES = ["pet_food", "pet_shampoo", "pet_ball", "pet_cushion", "pet_bowl"];
export const ITEM_RE = new RegExp(`^(minecraft:[a-z0-9_]{2,48}|galaxysmp:(${[...GROCERIES, ...PET_SUPPLIES].join("|")}))$`);

// Recipes. Factories turn raw materials into goods with a better yield than crafting by hand and no fuel.
// in: [[item, count], ...] for ONE batch; out: [item, count]; secs: one batch at normal speed.
// back: [item, count] that also comes out when the order is done (the empty buckets from milk).
const m = (id) => `minecraft:${id}`;
const g = (id) => `galaxysmp:${id}`;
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
  // Ingredients: dishes are cooked from these, and they can't be crafted
  { id: "flour", line: "Ingredients", name: "Flour", in: [[m("wheat"), 4]], out: [g("flour"), 6], secs: 15 },
  { id: "pizza_dough", line: "Ingredients", name: "Pizza dough", in: [[g("flour"), 6]], out: [g("pizza_dough"), 6], secs: 20 },
  { id: "pizza_sauce", line: "Ingredients", name: "Pizza sauce", in: [[m("beetroot"), 6], [m("sugar"), 1]], out: [g("pizza_sauce"), 8], secs: 20 },
  { id: "cheese", line: "Ingredients", name: "Cheese", in: [[m("milk_bucket"), 1]], out: [g("cheese"), 8], back: [m("bucket"), 1], secs: 25 },
  { id: "pepperoni", line: "Ingredients", name: "Pepperoni", in: [[m("porkchop"), 2]], out: [g("pepperoni"), 6], secs: 25 },
  { id: "sausage", line: "Ingredients", name: "Sausages", in: [[m("porkchop"), 3]], out: [g("sausage"), 6], secs: 25 },
  { id: "bun", line: "Ingredients", name: "Buns", in: [[g("flour"), 4]], out: [g("bun"), 6], secs: 20 },
  { id: "pasta", line: "Ingredients", name: "Pasta", in: [[g("flour"), 4], [m("egg"), 1]], out: [g("pasta"), 6], secs: 20 },
  { id: "tortilla", line: "Ingredients", name: "Tortillas", in: [[g("flour"), 4]], out: [g("tortilla"), 8], secs: 20 },
  // Ready food
  { id: "pizza_slice", line: "Ready food", name: "Pizza slices", in: [[g("pizza_dough"), 4], [g("pizza_sauce"), 4], [g("cheese"), 4]], out: [g("pizza_slice"), 20], secs: 40 },
  { id: "pepperoni_pizza_slice", line: "Ready food", name: "Pepperoni pizza slices", in: [[g("pizza_dough"), 4], [g("pizza_sauce"), 4], [g("cheese"), 4], [g("pepperoni"), 4]], out: [g("pepperoni_pizza_slice"), 20], secs: 45 },
  { id: "veggie_pizza_slice", line: "Ready food", name: "Veggie pizza slices", in: [[g("pizza_dough"), 4], [g("pizza_sauce"), 4], [g("cheese"), 4], [m("brown_mushroom"), 4]], out: [g("veggie_pizza_slice"), 20], secs: 45 },
  { id: "hot_dog", line: "Ready food", name: "Hot dogs", in: [[g("bun"), 8], [g("sausage"), 8]], out: [g("hot_dog"), 10], secs: 35 },
  { id: "donut", line: "Ready food", name: "Donuts", in: [[g("flour"), 4], [m("sugar"), 4], [m("cocoa_beans"), 2]], out: [g("donut"), 10], secs: 30 },
  // Drinks
  { id: "crafty_cola", line: "Drinks", name: "Crafty Cola", in: [[m("sugar"), 4], [m("cocoa_beans"), 2], [m("iron_ingot"), 1]], out: [g("crafty_cola"), 12], secs: 30 },
  { id: "berry_soda", line: "Drinks", name: "Berry Soda", in: [[m("sugar"), 4], [m("sweet_berries"), 6], [m("iron_ingot"), 1]], out: [g("berry_soda"), 12], secs: 30 },
  { id: "citrus_soda", line: "Drinks", name: "Citrus Soda", in: [[m("sugar"), 4], [m("glow_berries"), 4], [m("iron_ingot"), 1]], out: [g("citrus_soda"), 12], secs: 30 },
  { id: "root_beer", line: "Drinks", name: "Root Beer", in: [[m("sugar"), 4], [m("beetroot"), 4], [m("glass_bottle"), 8]], out: [g("root_beer"), 8], secs: 30 },
  { id: "apple_juice", line: "Drinks", name: "Apple Juice", in: [[m("apple"), 6], [m("glass_bottle"), 8]], out: [g("apple_juice"), 8], secs: 25 },
  { id: "milkshake", line: "Drinks", name: "Milkshakes", in: [[m("milk_bucket"), 1], [m("sugar"), 2], [m("sweet_berries"), 4], [m("paper"), 4]], out: [g("milkshake"), 4], back: [m("bucket"), 1], secs: 25 },
  // Pet Supplies
  { id: "pet_food", line: "Pet Supplies", name: "Pet food", in: [[m("wheat"), 4], [m("cod"), 2]], out: [g("pet_food"), 8], secs: 25 },
  { id: "pet_shampoo", line: "Pet Supplies", name: "Pet shampoo", in: [[m("glass_bottle"), 4], [m("sugar"), 2], [m("kelp"), 4]], out: [g("pet_shampoo"), 4], secs: 25 },
  { id: "pet_ball", line: "Pet Supplies", name: "Toy balls", in: [[m("white_wool"), 2], [m("slime_ball"), 1], [m("red_dye"), 1]], out: [g("pet_ball"), 4], secs: 25 },
  { id: "pet_cushion", line: "Pet Supplies", name: "Pet beds", in: [[m("blue_wool"), 3], [m("white_wool"), 2], [m("oak_planks"), 2]], out: [g("pet_cushion"), 2], secs: 40 },
  { id: "pet_bowl", line: "Pet Supplies", name: "Food bowls", in: [[m("iron_ingot"), 2]], out: [g("pet_bowl"), 4], secs: 30 },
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
export const prettyItem = (id) => String(id || "").replace(/^(minecraft|galaxysmp):/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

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
