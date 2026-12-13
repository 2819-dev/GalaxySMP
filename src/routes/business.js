// Business tools for companies: a public profile (emoji, tagline, where to find it), a product list, company news,
// and a job board where players apply and the Founder hires. No money moves here, so everything works offline.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive, roleOf, canSee, memberOnly, dollars } from "./stocks.js";
import { MAX_EMPLOYEES, MAX_WAGE } from "../../public/js/stock-math.js";

const MAX_PRODUCTS = 20, MAX_JOBS = 5, MAX_NEWS = 30;

async function log(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`;
}
async function staff(request, env, params, needFounder) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const m = await memberOnly(sql, who, Number(params.id));
  if (!m.mod) throw new HttpError(403, "Only the Founder and Co-Founders can do that.");
  if (needFounder && m.role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  return { sql, who, ...m };
}
const cents = (v) => { const n = Math.round(Number(v)); if (!(n >= 0 && n <= MAX_WAGE)) throw new HttpError(400, `An amount is between $0 and ${dollars(MAX_WAGE)}.`); return n; };

// GET /api/stocks/:id/business  (anyone who can see the company)
export async function businessView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await loadActive(sql, Number(params.id));
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  const id = Number(c.id);
  const role = who.xuid ? await roleOf(sql, c, who.xuid) : null;
  const mod = role === "founder" || role === "cofounder";
  const [products, news, jobs, mine, apps, partners, rev, followers, stats] = await Promise.all([
    sql`SELECT id, name, price_cents, note FROM company_products WHERE company_id = ${id} ORDER BY id`,
    sql`SELECT id, author, body, created_at FROM company_news WHERE company_id = ${id} ORDER BY id DESC LIMIT 10`,
    sql`SELECT id, title, wage_cents, description FROM company_jobs WHERE company_id = ${id} AND open ORDER BY id DESC`,
    who.xuid ? sql`SELECT job_id, status FROM company_applications WHERE company_id = ${id} AND xuid = ${who.xuid}` : [],
    mod ? sql`SELECT a.id, a.job_id, a.name, a.message, a.created_at, j.title FROM company_applications a JOIN company_jobs j ON j.id = a.job_id WHERE a.company_id = ${id} AND a.status = 'pending' ORDER BY a.id` : [],
    sql`SELECT c.id, c.name, c.ticker, c.emoji FROM company_partners p JOIN companies c ON c.id = CASE WHEN p.from_id = ${id} THEN p.to_id ELSE p.from_id END WHERE p.status = 'active' AND (p.from_id = ${id} OR p.to_id = ${id}) AND c.status = 'active' AND c.visibility = 'public'`,
    sql`SELECT name, stars, body, reply, created_at, xuid FROM company_reviews WHERE company_id = ${id} ORDER BY created_at DESC LIMIT 20`,
    sql`SELECT count(*)::int AS n FROM stock_watch WHERE company_id = ${id}`,
    sql`SELECT (SELECT count(*)::int FROM company_employees WHERE company_id = ${id}) AS staff,
               (SELECT count(*)::int FROM company_invoices WHERE from_id = ${id} AND status = 'paid') AS sold`,
  ]);
  const avg = rev.length ? rev.reduce((a, r) => a + r.stars, 0) / rev.length : 0;
  const badges = [
    jobs.length ? ["hiring", "📣", "Hiring"] : null,
    stats[0].staff >= 3 ? ["employer", "🧑‍🤝‍🧑", "Employer"] : null,
    partners.length >= 3 ? ["connected", "🔗", "Well connected"] : null,
    rev.length >= 3 && avg >= 4.5 ? ["rated", "⭐", "Top rated"] : null,
    followers[0].n >= 10 ? ["popular", "🔥", "Popular"] : null,
    stats[0].sold >= 5 ? ["seller", "🤝", "Trusted seller"] : null,
    Date.now() - new Date(c.created_at).getTime() >= 30 * 864e5 ? ["veteran", "🏛️", "Veteran"] : null,
  ].filter(Boolean).map(([key, emoji, label]) => ({ key, emoji, label }));
  const myApp = new Map(mine.map((a) => [Number(a.job_id), a.status]));
  return json({
    ok: true, canEdit: mod, isFounder: role === "founder",
    profile: { emoji: c.emoji || "", tagline: c.tagline || "", location: c.location || "" },
    products: products.map((p) => ({ id: Number(p.id), name: p.name, price: Number(p.price_cents), note: p.note })),
    news: news.map((n) => ({ id: Number(n.id), author: n.author, body: n.body, at: n.created_at })),
    jobs: jobs.map((j) => ({ id: Number(j.id), title: j.title, wage: Number(j.wage_cents), description: j.description, applied: myApp.get(Number(j.id)) || null })),
    applications: apps.map((a) => ({ id: Number(a.id), jobId: Number(a.job_id), job: a.title, name: a.name, message: a.message, at: a.created_at })),
    limits: { products: MAX_PRODUCTS, jobs: MAX_JOBS, news: MAX_NEWS },
    canApply: Boolean(who.xuid) && !role,
    partners: partners.map((x) => ({ id: Number(x.id), name: x.name, ticker: x.ticker, emoji: x.emoji || "" })),
    followers: followers[0].n,
    badges,
    rating: { count: rev.length, avg: rev.length ? rev.reduce((a, r) => a + r.stars, 0) / rev.length : 0 },
    reviews: rev.slice(0, 5).map((r) => ({ name: r.name, stars: r.stars, body: r.body, reply: r.reply || "", at: r.created_at, mine: r.xuid === who.xuid })),
    canReview: Boolean(who.xuid) && !role,
  });
}

// POST /api/stocks/:id/profile { emoji, tagline, location }  (Founder or Co-Founder)
export async function saveProfile(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, false);
  await rateLimit(env, "POLL_LIMITER", `coprof:${who.user.id}`);
  const body = await readJson(request);
  const emoji = [...String(body.emoji || "").trim()].slice(0, 2).join("");
  if (emoji && !/\p{Extended_Pictographic}/u.test(emoji)) throw new HttpError(400, "Pick an emoji for the icon.");
  const tagline = await clean(sql, body.tagline, 60, "Tagline");
  const location = await clean(sql, body.location, 60, "Location");
  await sql`UPDATE companies SET emoji = ${emoji}::text, tagline = ${tagline}::text, location = ${location}::text WHERE id = ${Number(c.id)}`;
  await log(sql, Number(c.id), who.name, "profile", tagline);
  return json({ ok: true, message: "Profile saved." });
}

// POST /api/stocks/:id/products { name, price, note }   /products/remove { id }
export async function productAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, false);
  await rateLimit(env, "POLL_LIMITER", `coprod:${who.user.id}`);
  const body = await readJson(request);
  const name = await clean(sql, body.name, 40, "Name");
  if (name.length < 2) throw new HttpError(400, "Give the product a name.");
  const note = await clean(sql, body.note, 80, "Note");
  const price = cents(body.price);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_products WHERE company_id = ${Number(c.id)}`;
  if (n >= MAX_PRODUCTS) throw new HttpError(400, `A company can list up to ${MAX_PRODUCTS} products.`);
  await sql`INSERT INTO company_products (company_id, name, price_cents, note) VALUES (${Number(c.id)}::bigint, ${name}::text, ${price}::bigint, ${note}::text)`;
  return json({ ok: true, message: `${name} added to your product list.` });
}
export async function productRemove(request, env, ctx, url, params) {
  const { sql, c } = await staff(request, env, params, false);
  const body = await readJson(request);
  await sql`DELETE FROM company_products WHERE company_id = ${Number(c.id)} AND id = ${Math.floor(Number(body.id) || 0)}::bigint`;
  return json({ ok: true, message: "Removed." });
}

// POST /api/stocks/:id/news { body }   /news/remove { id }
export async function newsAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, false);
  await rateLimit(env, "POLL_LIMITER", `conews:${who.user.id}`);
  const body = await readJson(request);
  const text = await clean(sql, body.body, 280, "News");
  if (text.length < 3) throw new HttpError(400, "Write a short update.");
  await sql`INSERT INTO company_news (company_id, author, body) VALUES (${Number(c.id)}::bigint, ${who.name}::text, ${text}::text)`;
  await sql`DELETE FROM company_news WHERE company_id = ${Number(c.id)} AND id < (SELECT id FROM company_news WHERE company_id = ${Number(c.id)} ORDER BY id DESC OFFSET ${MAX_NEWS}::int LIMIT 1)`;
  return json({ ok: true, message: "News posted." });
}
export async function newsRemove(request, env, ctx, url, params) {
  const { sql, c } = await staff(request, env, params, false);
  const body = await readJson(request);
  await sql`DELETE FROM company_news WHERE company_id = ${Number(c.id)} AND id = ${Math.floor(Number(body.id) || 0)}::bigint`;
  return json({ ok: true, message: "Removed." });
}

// Job board. POST /jobs { title, wage, description } and /jobs/close { id } (Founder)
export async function jobAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, true);
  await rateLimit(env, "POLL_LIMITER", `cojob:${who.user.id}`);
  const body = await readJson(request);
  const title = await clean(sql, body.title, 24, "Job title");
  if (title.length < 2) throw new HttpError(400, "Give the job a title.");
  const description = await clean(sql, body.description, 120, "Description");
  const wage = cents(body.wage);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_jobs WHERE company_id = ${Number(c.id)} AND open`;
  if (n >= MAX_JOBS) throw new HttpError(400, `You can have ${MAX_JOBS} open jobs at once.`);
  await sql`INSERT INTO company_jobs (company_id, title, wage_cents, description) VALUES (${Number(c.id)}::bigint, ${title}::text, ${wage}::bigint, ${description}::text)`;
  await log(sql, Number(c.id), who.name, "job posted", title);
  return json({ ok: true, message: `${title} is open for applications.` });
}
export async function jobClose(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, true);
  const body = await readJson(request);
  const done = await sql`UPDATE company_jobs SET open = false WHERE company_id = ${Number(c.id)} AND id = ${Math.floor(Number(body.id) || 0)}::bigint AND open RETURNING title`;
  if (!done.length) throw new HttpError(404, "That job isn't open.");
  await sql`UPDATE company_applications SET status = 'declined' WHERE job_id = ${Math.floor(Number(body.id))}::bigint AND status = 'pending'`;
  await log(sql, Number(c.id), who.name, "job closed", done[0].title);
  return json({ ok: true, message: "Job closed." });
}

// POST /api/stocks/:id/jobs/apply { id, message }   (anyone who can see the company and isn't part of it)
export async function jobApply(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `coapply:${who.user.id}`);
  const c = await loadActive(sql, Number(params.id));
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  if (await roleOf(sql, c, who.xuid)) throw new HttpError(400, "You're already part of this company.");
  const body = await readJson(request);
  const [job] = await sql`SELECT id, title FROM company_jobs WHERE id = ${Math.floor(Number(body.id) || 0)}::bigint AND company_id = ${Number(c.id)} AND open`;
  if (!job) throw new HttpError(404, "That job isn't open any more.");
  const message = await clean(sql, body.message, 140, "Message");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_applications WHERE xuid = ${who.xuid} AND status = 'pending'`;
  if (n >= 10) throw new HttpError(400, "You have 10 applications waiting. Wait for answers first.");
  const r = await sql`INSERT INTO company_applications (job_id, company_id, xuid, name, message) VALUES (${Number(job.id)}::bigint, ${Number(c.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${message}::text) ON CONFLICT (job_id, xuid) DO NOTHING RETURNING id`;
  if (!r.length) throw new HttpError(409, "You already applied for this job.");
  return json({ ok: true, message: `Application sent for ${job.title}.` });
}

// POST /api/stocks/:id/applications/decide { id, accept }   (Founder): accepting hires them with the job's title and wage
export async function appDecide(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, true);
  const body = await readJson(request);
  const [a] = await sql`SELECT a.id, a.xuid, a.name, j.title, j.wage_cents FROM company_applications a JOIN company_jobs j ON j.id = a.job_id WHERE a.id = ${Math.floor(Number(body.id) || 0)}::bigint AND a.company_id = ${Number(c.id)} AND a.status = 'pending'`;
  if (!a) throw new HttpError(404, "That application was already handled.");
  if (!body.accept) {
    await sql`UPDATE company_applications SET status = 'declined' WHERE id = ${Number(a.id)}`;
    return json({ ok: true, message: `Declined ${a.name}.` });
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_employees WHERE company_id = ${Number(c.id)} AND xuid <> ${a.xuid}`;
  if (n >= MAX_EMPLOYEES) throw new HttpError(400, `A company can have up to ${MAX_EMPLOYEES} employees.`);
  await sql`INSERT INTO company_employees (company_id, xuid, name, title, wage_cents) VALUES (${Number(c.id)}::bigint, ${a.xuid}::text, ${a.name}::text, ${a.title}::text, ${Number(a.wage_cents)}::bigint)
            ON CONFLICT (company_id, xuid) DO UPDATE SET title = EXCLUDED.title, wage_cents = EXCLUDED.wage_cents`;
  await sql`UPDATE company_applications SET status = 'accepted' WHERE id = ${Number(a.id)}`;
  await log(sql, Number(c.id), who.name, "hired", `${a.name}: ${a.title}`);
  return json({ ok: true, message: `${a.name} is now ${a.title}.` });
}

// POST /api/stocks/:id/reviews { stars, body }   (anyone who can see the company and isn't part of it; one review each, editable)
export async function reviewSave(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  await rateLimit(env, "POLL_LIMITER", `coreview:${who.user.id}`);
  const c = await loadActive(sql, Number(params.id));
  if (!(await canSee(sql, c, who.xuid))) throw new HttpError(404, "That company isn't on the market.");
  if (await roleOf(sql, c, who.xuid)) throw new HttpError(400, "You can't review a company you're part of.");
  const body = await readJson(request);
  const stars = Math.floor(Number(body.stars));
  if (!(stars >= 1 && stars <= 5)) throw new HttpError(400, "Choose 1 to 5 stars.");
  const text = await clean(sql, body.body, 140, "Review");
  await sql`INSERT INTO company_reviews (company_id, xuid, name, stars, body) VALUES (${Number(c.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${stars}::int, ${text}::text)
            ON CONFLICT (company_id, xuid) DO UPDATE SET stars = EXCLUDED.stars, body = EXCLUDED.body, created_at = now()`;
  return json({ ok: true, message: "Thanks for your review." });
}

// POST /api/stocks/:id/reviews/reply { name, body }   (Founder or Co-Founder answers a review; empty body removes the reply)
export async function reviewReply(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, false);
  await rateLimit(env, "POLL_LIMITER", `coreply:${who.user.id}`);
  const body = await readJson(request);
  const text = String(body.body || "").trim() ? await clean(sql, body.body, 140, "Reply") : "";
  const done = await sql`UPDATE company_reviews SET reply = ${text}::text WHERE company_id = ${Number(c.id)} AND lower(name) = lower(${String(body.name || "")}) RETURNING name`;
  if (!done.length) throw new HttpError(404, "That review isn't there any more.");
  return json({ ok: true, message: text ? "Reply posted." : "Reply removed." });
}
