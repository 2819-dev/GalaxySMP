// The government's rules, shared by the website and the server (src/routes/government.js).

// Kinds of agencies. `income` is money the server collects by itself for that kind (one open agency per kind, except "custom").
export const AGENCY_KINDS = {
  dmv: { name: "Motor vehicles (DMV)", example: "Department of Motor Vehicles", code: "DMV", color: "#2457eb", income: "IDs, driver's licenses, plates, repaints, towing and repairs",
    about: "Gives out IDs, licenses drivers and looks after every car on the road.",
    services: [["Vehicle inspection", "An officer checks your car and writes you a certificate.", 5000, 30], ["Road closure permit", "Close a road for a parade or an event.", 25000, 7]] },
  police: { name: "Police", example: "Police Department", code: "GPD", color: "#1d3f8f", income: "Fines and bail",
    about: "Keeps the server safe.", services: [["Background check", "A letter that says your record is clean (or not).", 2500, 30]] },
  fire: { name: "Fire department", example: "Fire Department", code: "FIRE", color: "#b3261e", income: "Fire extinguishers",
    about: "Puts out fires and keeps buildings safe.", services: [["Fire safety inspection", "A firefighter checks your building and its Fire Alarm.", 5000, 30]] },
  courts: { name: "Courts", example: "Supreme Court", code: "COURT", color: "#7a5a2b", income: "Court fines and filing fees",
    about: "Hears cases and makes rulings.", services: [["Certified ruling", "An official copy of a ruling in your case.", 2500, 0]] },
  school: { name: "Education", example: "Department of Education", code: "EDU", color: "#2f8f5b", income: "School course fees",
    about: "Runs the schools and their courses.", services: [["Diploma", "A diploma for the courses you've finished.", 1000, 0]] },
  airport: { name: "Aviation", example: "Aviation Authority", code: "FLY", color: "#0f8fb3", income: "Airport tickets",
    about: "Runs the airports.", services: [["Airstrip permit", "Build your own airstrip.", 100000, 90]] },
  licensing: { name: "Business licensing", example: "Business Bureau", code: "BIZB", color: "#b3570f", income: "Company filing fees, business licenses, permits and factory fees",
    about: "Registers companies and licenses businesses.", services: [["Business inspection", "An inspector visits and certifies your business.", 10000, 30]] },
  utilities: { name: "Power and water", example: "Power and Water Department", code: "PWR", color: "#c79a00", income: "Town utilities and upgrades",
    about: "Keeps the lights on in every town.", services: [["New connection", "Connect a new building to power and water.", 5000, 0]] },
  housing: { name: "Housing", example: "Housing Department", code: "HUD", color: "#8d3fb0", income: "Real estate agent licenses",
    about: "Looks after homes and the agents who sell them.", services: [["House inspection", "An inspector checks a home before you buy it.", 5000, 30]] },
  works: { name: "Public works", example: "Department of Public Works", code: "DPW", color: "#d1641e", income: "City parking meters and garages",
    about: "Builds and repairs roads, bridges and public buildings.", services: [["Report a problem", "A broken road, a missing light, anything public that needs fixing.", 0, 0]] },
  parks: { name: "Parks", example: "Parks Department", code: "PARK", color: "#3d8b37", income: "",
    about: "Looks after parks and public places.", services: [["Park reservation", "Book a park for a party or an event.", 5000, 7]] },
  custom: { name: "Something else", example: "Department of Fun", code: "", color: "#5b6b8c", income: "", about: "", services: [] },
};
export const KIND_KEYS = Object.keys(AGENCY_KINDS);

export const POWERS = {
  agencies: "Create and run agencies",
  budget: "Spend the budget and fund projects",
  laws: "Write laws and call votes",
  petitions: "Answer petitions and post notices",
  taxes: "Set tax rates",
  business: "Approve new companies and changes",
};
export const POWER_KEYS = Object.keys(POWERS);
export const TITLES = ["Vice President", "Chief of Staff", "Secretary of the Treasury", "Secretary of State", "Attorney General", "Senator", "Press Secretary"];

export const LAW_CATEGORIES = { traffic: "Traffic", safety: "Safety", property: "Property", business: "Business", public: "Public places", other: "Other" };
// Laws a government can start with, ready to sign (Start page), or to fill in the bill form. Fines are in cents, jail in minutes.
export const READY_LAWS = [
  { key: "speeding", title: "Speed limit in towns", body: "Drive slowly inside every town. Emergency vehicles on a call are allowed to go faster.", category: "traffic", fine: 15000, jail: 0 },
  { key: "license", title: "Driving without a license", body: "You need a valid driver's license to drive on public roads.", category: "traffic", fine: 25000, jail: 0 },
  { key: "theft", title: "Theft", body: "Don't take items, animals or vehicles that belong to someone else.", category: "property", fine: 50000, jail: 10 },
  { key: "damage", title: "Damaging property", body: "Don't break or change someone else's build, plot or public property without permission.", category: "property", fine: 100000, jail: 15 },
  { key: "trespass", title: "Trespassing", body: "Leave a private place when its owner or an officer asks you to.", category: "property", fine: 10000, jail: 0 },
  { key: "evading", title: "Running from the police", body: "Stop when an officer tells you to.", category: "safety", fine: 50000, jail: 10 },
  { key: "scam", title: "Fraud", body: "Don't lie to get money or items, and deliver what you sell.", category: "business", fine: 100000, jail: 10 },
  { key: "parks", title: "Keep public places clean", body: "Don't leave junk blocks, holes or loose lava and water in public places.", category: "public", fine: 7500, jail: 0 },
];
export const ALERT_LEVELS = { info: "Information", warning: "Warning", emergency: "Emergency" };
export const ALERT_HOURS = [1, 6, 24, 72, 168];

export const VOTE_DAYS = [1, 2, 3, 5, 7];
export const MIN_VOTES = 3;                    // fewer votes than this and a law doesn't pass
export const MAX_STAFF = 50, MAX_JOBS = 8, MAX_JOB_QUESTIONS = 3;   // per agency (src/routes/govteam.js)
export const MAX_LAW_FINE = 500_000;           // $5,000 (an officer's highest fine)
export const MAX_LAW_JAIL = 30;                // minutes
export const MAX_AGENCIES = 20;
export const MAX_SERVICES = 12;                // per agency
export const MAX_SERVICE_FEE = 1_000_000;      // $10,000
export const MAX_OFFICIALS = 20;
export const MAX_SALARY = 500_000;             // $5,000 a week
export const MAX_FUNDING = 100_000_000;        // $1,000,000 a week
export const MAX_OPEN_REQUESTS = 5;            // per player, waiting for an answer
export const SALES_TAX_MAX_BP = 1000;          // 10%
export const PROPERTY_RATE_MAX = 100;          // $1 a block a week (the usual rate is $0.10)

// Did a vote pass?
export function votePassed(yes, no) {
  return yes + no >= MIN_VOTES && yes > no;
}
export const SIGN_DAYS = 3;                    // the President signs or vetoes a bill within this, or it becomes law anyway
// Two thirds or more said yes: the President can't veto it
export const vetoProof = (yes, no) => yes > 0 && yes * 3 >= (yes + no) * 2;
// Sales tax on a sale (rounded down, so a tiny sale is never taxed more than it should be)
export function salesTax(cents, bp) {
  const rate = Math.max(0, Math.min(SALES_TAX_MAX_BP, Math.floor(Number(bp) || 0)));
  return Math.floor((Math.max(0, cents) * rate) / 10_000);
}
export const docNumber = (code, id) => `${code}-${String(id).padStart(5, "0")}`;
