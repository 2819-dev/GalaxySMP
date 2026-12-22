// Business tools for companies: a public profile (emoji, tagline, where to find it), a product list, company news,
// and a job board where players apply and the Founder (or a Manager / Recruiter) hires. Only hiring someone with a referral bonus moves money (it needs the game server).
import { entityLimits } from "../../public/js/entity-math.js";
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, loadActive, roleOf, canSee, memberOnly, dollars, bizTier, debit, pay } from "./stocks.js";
import { MAX_WAGE, BIZ_TIERS, BIZ_COVERS } from "../../public/js/stock-math.js";
import { MAX_REFERRAL_BONUS } from "../../public/js/biz-roles.js";
import { permsOf, recordHire, findReferral, claimReferral, undoReferral, referralHired, tell } from "./bizteam.js";
import { MAX_QUESTIONS, MAX_QUESTION, MAX_ANSWER } from "../../public/js/industry-math.js";

const optional = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");   // empty is allowed
const tierFor = async (env, sql, c) => entityLimits(c.entity, BIZ_TIERS[c.institution === "agency" ? "pro" : await bizTier(env, sql, c.owner_xuid)]);

async function log(sql, id, actor, action, detail = "") {
  await sql`INSERT INTO company_log (company_id, actor, action, detail) VALUES (${id}::bigint, ${actor}::text, ${action}::text, ${detail}::text)`;
}
// Who may do a thing. With `perm` (a permission from public/js/biz-roles.js) the Founder, Co-Founders and employees whose job role has that
// permission may; without it, the old rule: Founder and Co-Founders (and only the Founder when needFounder is set).
async function staff(request, env, params, needFounder, perm = null) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const m = await memberOnly(sql, who, Number(params.id));
  if (perm) {
    const p = await permsOf(sql, m.c, who.xuid);
    if (!p.perms.has(perm)) throw new HttpError(403, p.role === "employee" ? "Your job role can't do that." : "Only the Founder and the right job roles can do that.");
    return { sql, who, ...m, perms: p.perms, jobRole: p.jobRole };
  }
  if (!m.mod) throw new HttpError(403, "Only the Founder and Co-Founders can do that.");
  if (needFounder && m.role !== "founder") throw new HttpError(403, "Only the Founder can do that.");
  return { sql, who, ...m, perms: null, jobRole: "" };
}
const cents = (v) => { const n = Math.round(Number(v)); if (!(n >= 0 && n <= MAX_WAGE)) throw new HttpError(400, `An amount is between $0 and ${dollars(MAX_WAGE)}.`); return n; };

// GET /api/stocks/:id/business  (anyone who can see the company)
export async function businessView(request, env, ctx, url, params) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const c = await loadActive(sql, Number(params.id));
  if (!(await canSee(sql, c, who.xuid, who.user))) throw new HttpError(404, "That company isn't on the market.");
  const id = Number(c.id);
  const T = await tierFor(env, sql, c);
  const role = who.xuid ? await roleOf(sql, c, who.xuid) : null;
  if (!role) await sql`INSERT INTO company_views (company_id, day, n) VALUES (${id}::bigint, current_date, 1) ON CONFLICT (company_id, day) DO UPDATE SET n = company_views.n + 1`.catch(() => {});
  const mod = role === "founder" || role === "cofounder";
  const perms = who.xuid && role ? (await permsOf(sql, c, who.xuid)).perms : new Set();
  const [products, news, jobs, mine, apps, partners, rev, followers, stats] = await Promise.all([
    sql`SELECT id, name, price_cents, note FROM company_products WHERE company_id = ${id} ORDER BY id`,
    sql`SELECT id, author, body, created_at FROM company_news WHERE company_id = ${id} ORDER BY id DESC LIMIT 10`,
    sql`SELECT id, title, wage_cents, description, referral_cents, questions FROM company_jobs WHERE company_id = ${id} AND open ORDER BY id DESC`,
    who.xuid ? sql`SELECT job_id, status FROM company_applications WHERE company_id = ${id} AND xuid = ${who.xuid}` : [],
    (mod || perms.has("applications")) ? sql`SELECT a.id, a.job_id, a.name, a.message, a.answers, a.created_at, j.title FROM company_applications a JOIN company_jobs j ON j.id = a.job_id WHERE a.company_id = ${id} AND a.status = 'pending' ORDER BY a.id` : [],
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
    ok: true, canEdit: mod, isFounder: role === "founder", perms: [...perms],
    profile: { emoji: c.emoji || "", tagline: c.tagline || "", location: c.location || "" },
    products: products.map((p) => ({ id: Number(p.id), name: p.name, price: Number(p.price_cents), note: p.note })),
    news: news.map((n) => ({ id: Number(n.id), author: n.author, body: n.body, at: n.created_at })),
    jobs: jobs.map((j) => ({ id: Number(j.id), title: j.title, wage: Number(j.wage_cents), description: j.description, referralBonus: Number(j.referral_cents || 0), questions: Array.isArray(j.questions) ? j.questions : [], applied: myApp.get(Number(j.id)) || null })),
    applications: apps.map((a) => ({ id: Number(a.id), jobId: Number(a.job_id), job: a.title, name: a.name, message: a.message, answers: Array.isArray(a.answers) ? a.answers : [], at: a.created_at })),
    limits: { products: T.products, jobs: T.jobs, news: T.news },
    tier: T.name, perks: { brand: T.brand, contact: T.contact, analytics: T.analytics, featured: T.featured },
    brand: { cover: c.cover || "", accent: c.accent || "", contact: c.contact || "" },
    team: (await sql`SELECT name, title FROM company_employees WHERE company_id = ${id} ORDER BY hired_at LIMIT 40`).map((e) => ({ name: e.name, title: e.title })),
    franchiseOpen: Boolean(c.franchise_open) && !c.franchise_of, franchiseOf: c.franchise_of ? Number(c.franchise_of) : null,
    founder: c.owner_name, createdAt: c.created_at, industry: c.industry, kind: c.kind, description: c.description, visibility: c.visibility,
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
  const { sql, who, c, mod } = await staff(request, env, params, false, "profile");
  await rateLimit(env, "POLL_LIMITER", `coprof:${who.user.id}`);
  const body = await readJson(request);
  const T = await tierFor(env, sql, c);
  const emoji = [...String(body.emoji || "").trim()].slice(0, 2).join("");
  if (emoji && !/\p{Extended_Pictographic}/u.test(emoji)) throw new HttpError(400, "Pick an emoji for the icon.");
  const tagline = await optional(sql, body.tagline, 60, "Tagline");
  const location = await optional(sql, body.location, 60, "Location");
  // Marketing and Managers edit the text; the brand colours and contact line stay with the Founder and Co-Founders.
  const cover = mod ? String(body.cover || "").trim().toLowerCase() : (c.cover || "");
  const accent = mod ? String(body.accent || "").trim().toLowerCase() : (c.accent || "");
  const contact = !mod || body.contact === undefined ? (c.contact || "") : await optional(sql, body.contact, 60, "Contact");
  if (cover && !BIZ_COVERS.includes(cover)) throw new HttpError(400, "Pick one of the cover colours.");
  if (accent && !/^#[0-9a-f]{6}$/.test(accent)) throw new HttpError(400, "An accent colour looks like #3b82f6.");
  if (cover !== (c.cover || "") && cover && !T.brand) throw new HttpError(403, "Cover colours come with BIZ+ (Galaxy+).");
  if (accent !== (c.accent || "") && accent && !T.analytics) throw new HttpError(403, "A custom accent colour comes with BIZ Pro+ (Galaxy Pro+).");
  if (contact !== (c.contact || "") && contact && !T.contact) throw new HttpError(403, "A contact line comes with BIZ+ (Galaxy+).");
  await sql`UPDATE companies SET emoji = ${emoji}::text, tagline = ${tagline}::text, location = ${location}::text, cover = ${cover}::text, accent = ${accent}::text, contact = ${contact}::text WHERE id = ${Number(c.id)}`;
  await log(sql, Number(c.id), who.name, "profile", tagline);
  return json({ ok: true, message: "Profile saved." });
}

// POST /api/stocks/:id/products { name, price, note }   /products/remove { id }
export async function productAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, false, "products");
  await rateLimit(env, "POLL_LIMITER", `coprod:${who.user.id}`);
  const body = await readJson(request);
  const name = await clean(sql, body.name, 40, "Name");
  if (name.length < 2) throw new HttpError(400, "Give the product a name.");
  const note = await optional(sql, body.note, 80, "Note");
  const price = cents(body.price);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_products WHERE company_id = ${Number(c.id)}`;
  const T = await tierFor(env, sql, c);
  if (n >= T.products) throw new HttpError(400, `${T.name} companies can list up to ${T.products} products.`);
  await sql`INSERT INTO company_products (company_id, name, price_cents, note) VALUES (${Number(c.id)}::bigint, ${name}::text, ${price}::bigint, ${note}::text)`;
  return json({ ok: true, message: `${name} added to your product list.` });
}
export async function productRemove(request, env, ctx, url, params) {
  const { sql, c } = await staff(request, env, params, false, "products");
  const body = await readJson(request);
  await sql`DELETE FROM company_products WHERE company_id = ${Number(c.id)} AND id = ${Math.floor(Number(body.id) || 0)}::bigint`;
  return json({ ok: true, message: "Removed." });
}

// POST /api/stocks/:id/news { body }   /news/remove { id }
export async function newsAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, false, "news");
  await rateLimit(env, "POLL_LIMITER", `conews:${who.user.id}`);
  const body = await readJson(request);
  const text = await clean(sql, body.body, 280, "News");
  if (text.length < 3) throw new HttpError(400, "Write a short update.");
  await sql`INSERT INTO company_news (company_id, author, body) VALUES (${Number(c.id)}::bigint, ${who.name}::text, ${text}::text)`;
  await sql`DELETE FROM company_news WHERE company_id = ${Number(c.id)} AND id < (SELECT id FROM company_news WHERE company_id = ${Number(c.id)} ORDER BY id DESC OFFSET ${(await tierFor(env, sql, c)).news}::int LIMIT 1)`;
  return json({ ok: true, message: "News posted." });
}
export async function newsRemove(request, env, ctx, url, params) {
  const { sql, c } = await staff(request, env, params, false, "news");
  const body = await readJson(request);
  await sql`DELETE FROM company_news WHERE company_id = ${Number(c.id)} AND id = ${Math.floor(Number(body.id) || 0)}::bigint`;
  return json({ ok: true, message: "Removed." });
}

// Job board. POST /jobs { title, wage, description } and /jobs/close { id } (Founder)
export async function jobAdd(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, true, "jobs");
  await rateLimit(env, "POLL_LIMITER", `cojob:${who.user.id}`);
  const body = await readJson(request);
  const title = await clean(sql, body.title, 24, "Job title");
  if (title.length < 2) throw new HttpError(400, "Give the job a title.");
  const description = await optional(sql, body.description, 120, "Description");
  const wage = cents(body.wage);
  const referral = Math.round(Number(body.referralBonus) || 0);   // paid by the Founder when someone referred for this job is hired and stays 7 days
  if (!(referral >= 0 && referral <= MAX_REFERRAL_BONUS)) throw new HttpError(400, `A referral bonus is between $0 and ${dollars(MAX_REFERRAL_BONUS)}.`);
  // the application form: up to 3 short questions every applicant answers
  const questions = [];
  for (const q of (Array.isArray(body.questions) ? body.questions : []).slice(0, MAX_QUESTIONS)) {
    const t = await optional(sql, q, MAX_QUESTION, "Question");
    if (t) questions.push(t);
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_jobs WHERE company_id = ${Number(c.id)} AND open`;
  const T = await tierFor(env, sql, c);
  if (n >= T.jobs) throw new HttpError(400, `${T.name} companies can have ${T.jobs} open jobs at once.`);
  await sql`INSERT INTO company_jobs (company_id, title, wage_cents, description, referral_cents, questions) VALUES (${Number(c.id)}::bigint, ${title}::text, ${wage}::bigint, ${description}::text, ${referral}::bigint, ${JSON.stringify(questions)}::jsonb)`;
  await log(sql, Number(c.id), who.name, "job posted", title);
  return json({ ok: true, message: `${title} is open for applications.` });
}
export async function jobClose(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, true, "jobs");
  const body = await readJson(request);
  const done = await sql`UPDATE company_jobs SET open = false WHERE company_id = ${Number(c.id)} AND id = ${Math.floor(Number(body.id) || 0)}::bigint AND open RETURNING title`;
  if (!done.length) throw new HttpError(404, "That job isn't open.");
  await sql`UPDATE company_applications SET status = 'declined' WHERE job_id = ${Math.floor(Number(body.id))}::bigint AND status = 'pending'`;
  await sql`UPDATE company_referrals SET status = 'cancelled' WHERE job_id = ${Math.floor(Number(body.id))}::bigint AND status = 'open'`;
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
  const [job] = await sql`SELECT id, title, questions FROM company_jobs WHERE id = ${Math.floor(Number(body.id) || 0)}::bigint AND company_id = ${Number(c.id)} AND open`;
  if (!job) throw new HttpError(404, "That job isn't open any more.");
  const message = await optional(sql, body.message, 140, "Message");
  const qs = Array.isArray(job.questions) ? job.questions : [];
  const given = Array.isArray(body.answers) ? body.answers : [];
  const answers = [];
  for (const [i, q] of qs.entries()) {
    const a = await optional(sql, given[i], MAX_ANSWER, "Answer");
    if (!a) throw new HttpError(400, `Answer every question on the form: "${q}"`);
    answers.push({ q, a });
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_applications WHERE xuid = ${who.xuid} AND status = 'pending'`;
  if (n >= 10) throw new HttpError(400, "You have 10 applications waiting. Wait for answers first.");
  const r = await sql`INSERT INTO company_applications (job_id, company_id, xuid, name, message, answers) VALUES (${Number(job.id)}::bigint, ${Number(c.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${message}::text, ${JSON.stringify(answers)}::jsonb) ON CONFLICT (job_id, xuid) DO NOTHING RETURNING id`;
  if (!r.length) throw new HttpError(409, "You already applied for this job.");
  const leads = await sql`SELECT xuid FROM company_members WHERE company_id = ${Number(c.id)} AND role = 'cofounder'`;
  await tell(env, sql, [c.owner_xuid, ...leads.map((x) => x.xuid)], `${who.name} applied to be ${job.title}`, `At ${c.name}. Hire or decline in Team.`, `apply-${c.id}`, `/biz/#/m/${c.id}/team`);
  return json({ ok: true, message: `Application sent for ${job.title}.` });
}

// POST /api/stocks/:id/applications/decide { id, accept }   (Founder, or a Manager / Recruiter): accepting hires them with the job's title and wage.
// If someone referred them and the job has a referral bonus, only the Founder can hire: the bonus is taken from the Founder's balance now
// (the game server must be online) and waits 7 days before the referrer gets it (see bizteam.js).
export async function appDecide(request, env, ctx, url, params) {
  const { sql, who, c, role } = await staff(request, env, params, true, "applications");
  const body = await readJson(request);
  const note = await optional(sql, body.note, 200, "Note");
  const [a] = await sql`SELECT a.id, a.xuid, a.name, j.id AS job_id, j.title, j.wage_cents, j.referral_cents FROM company_applications a JOIN company_jobs j ON j.id = a.job_id WHERE a.id = ${Math.floor(Number(body.id) || 0)}::bigint AND a.company_id = ${Number(c.id)} AND a.status = 'pending'`;
  if (!a) throw new HttpError(404, "That application was already handled.");
  if (!body.accept) {
    const done = await sql`UPDATE company_applications SET status = 'declined', note = ${note}, decided_at = now() WHERE id = ${Number(a.id)} AND status = 'pending' RETURNING id`;
    if (!done.length) throw new HttpError(404, "That application was already handled.");
    await tell(env, sql, [a.xuid], `${c.name} said no for ${a.title}`, note || "Thanks for applying. Look for other open jobs in Galaxy Business.", `app-${a.id}`, "/biz/#/home");
    return json({ ok: true, message: `Declined ${a.name}.` });
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_employees WHERE company_id = ${Number(c.id)} AND xuid <> ${a.xuid}`;
  const T = await tierFor(env, sql, c);
  if (n >= T.employees) throw new HttpError(400, `${T.name} companies can have up to ${T.employees} employees.`);
  const found = await findReferral(sql, a, { id: a.job_id, referral_cents: a.referral_cents });
  if (found.bonus > 0 && role !== "founder") throw new HttpError(403, `${a.name} was referred and this job pays a ${dollars(found.bonus)} referral bonus. Only the Founder can hire them, because the bonus comes from the Founder's balance.`);
  // one statement claims the application, so two people can't hire the same applicant (or charge the bonus twice)
  const claim = await sql`UPDATE company_applications SET status = 'hiring' WHERE id = ${Number(a.id)} AND status = 'pending' RETURNING id`;
  if (!claim.length) throw new HttpError(409, "That application was already handled.");
  const undo = async () => { await sql`UPDATE company_applications SET status = 'pending' WHERE id = ${Number(a.id)} AND status = 'hiring'`; };
  let ref = found.ref, bonus = found.bonus;
  if (ref && !(await claimReferral(sql, ref, bonus))) { ref = null; bonus = 0; }
  try { if (bonus > 0) await debit(env, c.owner_xuid, bonus, `Referral bonus for hiring ${a.name} at ${c.ticker}`); }
  catch (e) { await undoReferral(sql, ref); await undo(); throw e; }   // offline or not enough money: nobody is hired, nothing is taken
  try {
    await sql`INSERT INTO company_employees (company_id, xuid, name, title, wage_cents) VALUES (${Number(c.id)}::bigint, ${a.xuid}::text, ${a.name}::text, ${a.title}::text, ${Number(a.wage_cents)}::bigint)
              ON CONFLICT (company_id, xuid) DO UPDATE SET title = EXCLUDED.title, wage_cents = EXCLUDED.wage_cents`;
    await recordHire(sql, { companyId: Number(c.id), xuid: a.xuid, name: a.name, title: a.title });
  } catch (e) {
    if (bonus > 0) await pay(env, sql, c.owner_xuid, c.owner_name, bonus, `Business: referral bonus refund for ${c.ticker}`).catch(() => {});
    await undoReferral(sql, ref); await undo();
    throw e;
  }
  await sql`UPDATE company_applications SET status = 'accepted', note = ${note}, decided_at = now() WHERE id = ${Number(a.id)}`;
  await tell(env, sql, [a.xuid], `You're hired at ${c.name}!`, `You're now ${a.title}${Number(a.wage_cents) ? ` (${dollars(Number(a.wage_cents))} per payday)` : ""}.${note ? ` ${note}` : ""}`, `app-${a.id}`, `/biz/#/m/${c.id}/overview`);
  await log(sql, Number(c.id), who.name, "hired", `${a.name}: ${a.title}${bonus > 0 ? `, referral bonus ${dollars(bonus)} on hold` : ""}`);
  await referralHired(env, sql, c, ref, bonus, a);
  return json({ ok: true, message: `${a.name} is now ${a.title}.${bonus > 0 ? ` The ${dollars(bonus)} referral bonus is on hold for 7 days.` : ""}` });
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
  const text = await optional(sql, body.body, 140, "Review");
  await sql`INSERT INTO company_reviews (company_id, xuid, name, stars, body) VALUES (${Number(c.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${stars}::int, ${text}::text)
            ON CONFLICT (company_id, xuid) DO UPDATE SET stars = EXCLUDED.stars, body = EXCLUDED.body, created_at = now()`;
  return json({ ok: true, message: "Thanks for your review." });
}

// POST /api/stocks/:id/reviews/reply { name, body }   (Founder or Co-Founder answers a review; empty body removes the reply)
export async function reviewReply(request, env, ctx, url, params) {
  const { sql, who, c } = await staff(request, env, params, false, "replies");
  await rateLimit(env, "POLL_LIMITER", `coreply:${who.user.id}`);
  const body = await readJson(request);
  const text = String(body.body || "").trim() ? await clean(sql, body.body, 140, "Reply") : "";
  const done = await sql`UPDATE company_reviews SET reply = ${text}::text WHERE company_id = ${Number(c.id)} AND lower(name) = lower(${String(body.name || "")}) RETURNING name`;
  if (!done.length) throw new HttpError(404, "That review isn't there any more.");
  return json({ ok: true, message: text ? "Reply posted." : "Reply removed." });
}

// GET /api/stocks/:id/analytics   (BIZ Pro+ companies: Founder and Co-Founders)
export async function analytics(request, env, ctx, url, params) {
  const { sql, c } = await staff(request, env, params, false);
  const T = await tierFor(env, sql, c);
  if (!T.analytics) throw new HttpError(403, "Analytics come with BIZ Pro+ (Galaxy Pro+).");
  const id = Number(c.id);
  const [views, trades, f] = await Promise.all([
    sql`SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(v.n, 0)::int AS n FROM generate_series(current_date - 13, current_date, interval '1 day') d LEFT JOIN company_views v ON v.company_id = ${id} AND v.day = d::date ORDER BY d`,
    sql`SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(sum(t.cents), 0)::bigint AS volume, count(t.id)::int AS n FROM generate_series(current_date - 13, current_date, interval '1 day') d
          LEFT JOIN stock_trades t ON t.company_id = ${id} AND t.side IN ('buy', 'sell') AND t.created_at::date = d::date GROUP BY d ORDER BY d`,
    sql`SELECT (SELECT count(*)::int FROM stock_watch WHERE company_id = ${id}) AS followers, (SELECT count(DISTINCT xuid)::int FROM stock_holdings WHERE company_id = ${id} AND shares > 0) AS holders`,
  ]);
  return json({ ok: true, views: views.map((x) => ({ day: x.day, n: x.n })), volume: trades.map((x) => ({ day: x.day, cents: Number(x.volume), n: x.n })), followers: f[0].followers, holders: f[0].holders });
}
