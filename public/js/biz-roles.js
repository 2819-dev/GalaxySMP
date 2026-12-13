// Job roles for employees of a company in Galaxy Business, and exactly what each one may do.
// Used by the server (to enforce) and the app (to show or hide buttons). The server is the only authority.
// Money leaving the company (payroll, dividends, paying invoices, filing fees, dissolving, bonuses, raises) is Founder only, always.

export const JOB_ROLES = {
  manager: { name: "Manager", blurb: "Posts news, products and jobs, answers reviews, hires people, sets the schedule and answers time off." },
  accountant: { name: "Accountant", blurb: "Reads the ledger and invoices and sends invoices up to a limit. Never moves money out." },
  recruiter: { name: "Recruiter", blurb: "Posts jobs and answers applications." },
  marketing: { name: "Marketing", blurb: "Posts news and products and edits the profile text." },
};

export const PERMS = {
  news: "Post company news",
  products: "Edit the product list",
  profile: "Edit profile text (icon, tagline, location)",
  replies: "Answer customer reviews",
  jobs: "Post and close jobs",
  applications: "Hire or decline applicants",
  ledger: "See the ledger and invoices",
  invoices: "Send invoices (up to a limit)",
  schedule: "Set the weekly schedule",
  timeoff: "Approve or decline time off",
  reviews: "Write and read performance reviews",
  roles: "Give employees a job role",
};

export const ROLE_PERMS = {
  manager: ["news", "products", "profile", "replies", "jobs", "applications", "schedule", "timeoff", "reviews"],
  accountant: ["ledger", "invoices"],
  recruiter: ["jobs", "applications"],
  marketing: ["news", "products", "profile"],
};
// Co-Founders keep what they could always do, plus the team tools (but not jobs, hiring, reviews or any money).
export const COFOUNDER_PERMS = ["news", "products", "profile", "replies", "ledger", "invoices", "schedule", "timeoff", "roles"];
export const FOUNDER_PERMS = Object.keys(PERMS);

// What the Founder alone can do (all of it takes money from the Founder or ends something).
export const FOUNDER_ONLY = ["Run payroll", "Pay dividends", "Pay invoices", "Filing fees (rename, public or private)", "Dissolve the company", "Fire people", "Give bonuses and raises", "Hire when a referral bonus is attached"];

export const ACCOUNTANT_INVOICE_CAP = 100_000;   // $1,000 per invoice for employees who may send invoices
export const MAX_BONUS = 500_000;                 // $5,000 per bonus
export const MAX_REFERRAL_BONUS = 50_000;         // $500 per referral
export const REFERRAL_HOLD_DAYS = 7;
export const MAX_SHIFTS = 14;
export const MAX_TIMEOFF_DAYS = 30;
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// The permissions someone has: role is "founder" | "cofounder" | "shareholder" | "employee" (from the stocks roleOf), jobRole one of JOB_ROLES or "".
export function permsFor(role, jobRole = "") {
  const out = new Set();
  if (role === "founder") FOUNDER_PERMS.forEach((p) => out.add(p));
  if (role === "cofounder") COFOUNDER_PERMS.forEach((p) => out.add(p));
  if (role === "employee" || role === "cofounder") (ROLE_PERMS[jobRole] || []).forEach((p) => out.add(p));
  return out;
}
