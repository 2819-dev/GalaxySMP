// Build jobs for construction companies (Galaxy Business > Jobs > Build jobs, and /business > Build jobs in game).
//   1. A client (a player, or a company) posts what they want built, with a budget. Nothing is paid yet.
//   2. Construction companies (industry Construction) send a plan: what they'll build, the price, the days and 1 to 6 stages.
//   3. The client asks for changes, or approves ONE plan. Approving moves the whole price out of the client's account.
//   4. The company finishes the stages in order. The client approves each one and its part is paid to the company.
// Every stage is a row in bank_contracts, so holding the money, reviewing, paying by itself after 5 days and staff decisions
// are the bank's contracts (contracts.js). This file only has the job around them.
// While a job runs on a plot, the company's team may build there (pluginInfo > the game's construction.py). A job in a public
// place needs the government's Construction permit (industry.js) before its first stage can be finished.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { can } from "../lib/perms.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { me, linked, clean, dollars, loadActive } from "./stocks.js";
import { companyAccount, playerAccounts, assertBanked, tell } from "./bank.js";
import { refund } from "./contracts.js";
import { voiceStub } from "./voice.js";
import { CONTRACT_REVIEW_DAYS } from "../../public/js/bank-math.js";
import {
  BUILD_MIN, BUILD_MAX, BUILD_DAYS, MAX_STAGES, MIN_STAGE, MAX_OPEN_BUILDS, MAX_BUILDS_AT_ONCE, BUILD_OPEN_DAYS, MAX_BUILD_PHOTOS, BUILDER_INDUSTRY, PLACES,
  splitPrice, stagesProblem,
} from "../../public/js/build-math.js";

const num = (v) => Number(v || 0);
const int = (v) => Math.floor(Number(v) || 0);
const opt = async (sql, v, max, label) => (String(v || "").trim() ? clean(sql, v, max, label) : "");
const jobUrl = (id) => `/biz/#/jobs/build/${Number(id)}`;
const say = (env, sql, xuids, title, body, id) => tell(env, sql, xuids, title, body, `build-${id}`, jobUrl(id));

async function start(request, env, write = "") {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  if (write) await rateLimit(env, "POLL_LIMITER", `build:${write}:${who.user.id}`);
  return { sql, who };
}
// The companies this player runs (Founder or Co-Founder), without the government.
async function ledBy(sql, xuid) {
  return (await sql`SELECT c.id, c.name, c.ticker, c.industry, c.frozen_at, COALESCE(a.balance_cents, 0) AS balance FROM companies c LEFT JOIN bank_accounts a ON a.company_id = c.id AND a.kind = 'company'
     WHERE c.status = 'active' AND c.institution IS DISTINCT FROM 'government' AND c.institution IS DISTINCT FROM 'agency'
       AND (c.owner_xuid = ${xuid}::text OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid}::text AND m.role = 'cofounder')) ORDER BY c.name`)
    .map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker, balance: num(c.balance), builder: c.industry === BUILDER_INDUSTRY, frozen: Boolean(c.frozen_at) }));
}
async function leadsOf(sql, companyId) {
  return (await sql`SELECT owner_xuid AS xuid FROM companies WHERE id = ${companyId}::bigint UNION SELECT xuid FROM company_members WHERE company_id = ${companyId}::bigint AND role = 'cofounder'`).map((r) => r.xuid);
}
async function load(sql, id) {
  const [j] = await sql`SELECT j.*, cc.name AS client_company, bc.name AS builder, bc.ticker AS builder_ticker, bc.logo AS builder_logo, bc.emoji AS builder_emoji
                          FROM build_jobs j LEFT JOIN companies cc ON cc.id = j.client_company_id LEFT JOIN companies bc ON bc.id = j.company_id WHERE j.id = ${int(id)}::bigint`;
  if (!j) throw new HttpError(404, "That build job doesn't exist.");
  return j;
}
const clientName = (j) => j.client_company || j.client_name || "The client";
const clientsOf = async (sql, j) => (j.client_company_id ? leadsOf(sql, Number(j.client_company_id)) : [j.client_xuid]);
const runsJob = (j, who, led) => (j.client_company_id ? led.some((c) => c.id === Number(j.client_company_id)) : j.client_xuid === who.xuid);

async function asClient(sql, who, id) {
  const j = await load(sql, id);
  if (!runsJob(j, who, await ledBy(sql, who.xuid))) throw new HttpError(403, "Only the client can do that.");
  return j;
}
// a construction company this player runs, that can take work
async function builderOf(sql, who, id) {
  const c = await loadActive(sql, int(id));
  if (!(await ledBy(sql, who.xuid)).some((x) => x.id === Number(c.id))) throw new HttpError(403, "Only the company's Founder or a Co-Founder can do that.");
  if (c.industry !== BUILDER_INDUSTRY) throw new HttpError(400, `${c.name} isn't a construction company. Set its industry to Construction in its Settings first.`);
  await assertBanked(sql, Number(c.id), c.name);
  return c;
}

// pictures: ids from /api/biz/images that this person uploaded (or that this job or plan already has)
async function pictures(sql, who, list, had = []) {
  const ids = [...new Set((Array.isArray(list) ? list : []).map(int).filter((n) => n > 0))].slice(0, MAX_BUILD_PHOTOS);
  if (!ids.length) return [];
  const old = had.map((i) => Number(i.id)).filter((i) => ids.includes(i));
  const rows = await sql`SELECT id, w, h FROM biz_images WHERE id = ANY(${ids}::bigint[]) AND (user_id = ${who.user.id}::bigint OR id = ANY(${old}::bigint[]))`;
  if (rows.length !== ids.length) throw new HttpError(400, "One of the pictures didn't upload. Add it again.");
  const by = new Map(rows.map((r) => [Number(r.id), r]));
  return ids.map((id) => ({ id, w: by.get(id).w, h: by.get(id).h }));
}
const shapePics = (v) => (Array.isArray(v) ? v : []).map((i) => ({ id: Number(i.id), url: `/api/biz/images/${Number(i.id)}`, w: i.w, h: i.h }));

const shapeJob = (j, extra = {}) => ({
  id: Number(j.id), title: j.title, description: j.description, budget: num(j.budget_cents), days: j.days, place: j.place, placeName: PLACES[j.place], placeNote: j.place_note,
  plot: j.plot_id ? { id: j.plot_id, label: j.plot_label } : null, where: j.dim ? { dim: j.dim, x: j.x, y: j.y, z: j.z } : null, images: shapePics(j.images), status: j.status,
  client: { name: clientName(j), xuid: j.client_company_id ? null : j.client_xuid, company: j.client_company_id ? Number(j.client_company_id) : null },
  builder: j.company_id ? { id: Number(j.company_id), name: j.builder || "The company", ticker: j.builder_ticker, logo: j.builder_logo || "", emoji: j.builder_emoji || "" } : null,
  price: j.price_cents == null ? null : num(j.price_cents), note: j.note, deadlineAt: j.deadline_at, startedAt: j.started_at, closedAt: j.closed_at, at: j.created_at, plans: num(j.plans), ...extra,
});
const shapePlan = (p) => ({
  id: Number(p.id), company: { id: Number(p.company_id), name: p.company, ticker: p.ticker, logo: p.logo || "", emoji: p.emoji || "" }, by: p.by_name, text: p.body, price: num(p.price_cents), days: p.days,
  stages: (p.stages || []).map((s) => ({ name: s.name, cents: num(s.cents) })), images: shapePics(p.images), version: p.version, status: p.status, note: p.note, at: p.updated_at, done: num(p.done), stars: p.stars == null ? null : num(p.stars),
});

// the client's plots, from the game server (none while it's offline: the game's own menu fills in the plot you stand in)
async function plotsOf(env, xuid) {
  const live = await voiceStub(env).fetch("https://voice/internal/map").then((r) => r.json()).catch(() => ({}));
  return (live.plots || []).filter((p) => p.ownerXuid === xuid && p.kind !== "area")
    .map((p) => ({ id: String(p.id), label: p.label || `Plot ${p.id}`, x: Math.round((num(p.x1) + num(p.x2)) / 2), z: Math.round((num(p.z1) + num(p.z2)) / 2), dim: p.dim || "Overworld" }));
}

const rules = { min: BUILD_MIN, max: BUILD_MAX, days: BUILD_DAYS, maxStages: MAX_STAGES, minStage: MIN_STAGE, openDays: BUILD_OPEN_DAYS, reviewDays: CONTRACT_REVIEW_DAYS, places: PLACES };

// GET /api/build -> open jobs, the ones I posted, and the ones my companies planned or work on
export async function list(request, env) {
  const sql = getDb(env);
  const who = await me(request, env, sql);
  const x = who.xuid || "";
  const companies = x ? await ledBy(sql, x) : [];
  const ids = companies.map((c) => c.id);
  const select = (rows) => rows.map((j) => shapeJob(j, { mine: runsJob(j, who, companies), planned: Boolean(j.planned), waiting: num(j.waiting) }));
  const [open, mine, work, plots] = await Promise.all([
    sql`SELECT j.*, cc.name AS client_company, (SELECT count(*) FROM build_plans p WHERE p.job_id = j.id AND p.status IN ('sent', 'changes'))::int AS plans,
               EXISTS (SELECT 1 FROM build_plans p WHERE p.job_id = j.id AND p.company_id = ANY(${ids}::bigint[]) AND p.status IN ('sent', 'changes')) AS planned
          FROM build_jobs j LEFT JOIN companies cc ON cc.id = j.client_company_id WHERE j.status = 'open' ORDER BY j.id DESC LIMIT 100`,
    x ? sql`SELECT j.*, cc.name AS client_company, bc.name AS builder, bc.ticker AS builder_ticker, bc.logo AS builder_logo, bc.emoji AS builder_emoji,
               (SELECT count(*) FROM build_plans p WHERE p.job_id = j.id AND p.status IN ('sent', 'changes'))::int AS plans,
               CASE WHEN j.status = 'open' THEN (SELECT count(*) FROM build_plans p WHERE p.job_id = j.id AND p.status = 'sent')
                    ELSE (SELECT count(*) FROM bank_contracts k WHERE k.build_job_id = j.id AND k.status = 'submitted') END::int AS waiting
          FROM build_jobs j LEFT JOIN companies cc ON cc.id = j.client_company_id LEFT JOIN companies bc ON bc.id = j.company_id
         WHERE ((j.client_company_id IS NULL AND j.client_xuid = ${x}::text) OR j.client_company_id = ANY(${ids}::bigint[]))
           AND (j.status IN ('open', 'building') OR j.closed_at > now() - interval '30 days') ORDER BY j.id DESC LIMIT 50` : [],
    ids.length ? sql`SELECT j.*, cc.name AS client_company, bc.name AS builder, bc.ticker AS builder_ticker, bc.logo AS builder_logo, bc.emoji AS builder_emoji, true AS planned,
               (SELECT count(*) FROM build_plans p WHERE p.job_id = j.id AND p.status = 'changes' AND p.company_id = ANY(${ids}::bigint[]))::int AS waiting
          FROM build_jobs j LEFT JOIN companies cc ON cc.id = j.client_company_id LEFT JOIN companies bc ON bc.id = j.company_id
         WHERE (j.company_id = ANY(${ids}::bigint[]) AND (j.status = 'building' OR j.closed_at > now() - interval '30 days'))
            OR (j.status = 'open' AND EXISTS (SELECT 1 FROM build_plans p WHERE p.job_id = j.id AND p.company_id = ANY(${ids}::bigint[]) AND p.status IN ('sent', 'changes'))) ORDER BY j.id DESC LIMIT 50` : [],
    x && !new URL(request.url).searchParams.has("lite") ? plotsOf(env, x) : [],
  ]);
  return json({ ok: true, linked: Boolean(x), open: select(open), mine: select(mine), work: select(work), companies, plots, rules });
}

// Does this job need a paper before anyone builds? { kind, ok, text } or null.
async function paperFor(sql, j) {
  if (!["open", "building"].includes(j.status)) return null;
  if (j.place === "public") {
    const [p] = await sql`SELECT 1 AS x FROM biz_permits WHERE kind = 'construction' AND status = 'approved' AND ends_on >= COALESCE(${j.started_at}::timestamptz, now())::date
       AND starts_on <= current_date AND (company_id = ${j.company_id}::bigint OR company_id = ${j.client_company_id}::bigint OR (company_id IS NULL AND xuid = ${j.client_xuid}::text)) LIMIT 1`;
    return { kind: "construction", ok: Boolean(p), text: p ? "The Construction permit is approved." : "Building in a public place needs a Construction permit from the government. The company or the client applies for it, and it has to be approved before the first stage can be finished." };
  }
  if (j.plot_id) {   // a town's shared plot, in a town that asks for building permits (towns.js)
    const [t] = await sql`SELECT t.name, tp.owner_xuid, EXISTS (SELECT 1 FROM town_permits x WHERE x.town_id = t.id AND x.plot_id = tp.plot_id AND x.xuid = ${j.client_xuid}::text AND x.status = 'approved') AS ok
       FROM town_plots tp JOIN towns t ON t.id = tp.town_id WHERE tp.plot_id = ${j.plot_id}::text AND t.permits_required`;
    if (t && t.owner_xuid !== j.client_xuid) return { kind: "town", ok: t.ok, text: t.ok ? `${t.name} approved the building permit, and it covers the hired company too.` : `${t.name} asks for a building permit on its shared plots. The client applies in Community > #Town Chat > Permits. Once it's approved, the hired company can build there too.` };
  }
  return null;
}

// GET /api/build/:id -> the job, its plans (the client sees all, a company sees its own) and its stages
export async function view(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env);
  const j = await load(sql, params.id);
  const companies = await ledBy(sql, who.xuid);
  const client = runsJob(j, who, companies), staff = can(who.user, "manage_economy");
  const builder = Boolean(j.company_id && companies.some((c) => c.id === Number(j.company_id)));
  const [crew] = j.company_id ? await sql`SELECT 1 AS x FROM company_employees WHERE company_id = ${Number(j.company_id)} AND xuid = ${who.xuid}` : [];
  const inside = client || builder || staff || Boolean(crew);
  const [plans, stages, paper] = await Promise.all([
    sql`SELECT p.*, c.name AS company, c.ticker, c.logo, c.emoji, (SELECT count(*) FROM build_jobs d WHERE d.company_id = p.company_id AND d.status = 'done')::int AS done,
               (SELECT round(avg(r.stars), 1) FROM company_reviews r WHERE r.company_id = p.company_id) AS stars
          FROM build_plans p JOIN companies c ON c.id = p.company_id
         WHERE p.job_id = ${Number(j.id)} AND p.status <> 'withdrawn' AND (${client || staff} OR p.company_id = ANY(${companies.map((c) => c.id)}::bigint[])) ORDER BY (p.status = 'approved') DESC, p.id`,
    inside && j.company_id ? sql`SELECT * FROM bank_contracts WHERE build_job_id = ${Number(j.id)} ORDER BY stage` : [],
    inside || j.status === "open" ? paperFor(sql, j) : null,
  ]);
  const at = stages.findIndex((s) => ["accepted", "submitted", "disputed"].includes(s.status));
  const cur = at < 0 ? null : stages[at];
  const running = j.status === "building", late = Boolean(running && j.deadline_at && new Date(j.deadline_at) < new Date());
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM build_plans WHERE job_id = ${Number(j.id)} AND status IN ('sent', 'changes')`;
  return json({
    ok: true, job: shapeJob({ ...j, plans: n }), client, builder, crew: Boolean(crew), late, paper, rules,
    companies: companies.filter((c) => c.builder && !c.frozen && c.id !== Number(j.client_company_id || 0)),
    plans: plans.map(shapePlan),
    stages: stages.map((s, i) => ({ id: Number(s.id), stage: s.stage, name: s.description, cents: num(s.pay_cents), status: s.status === "accepted" && i !== at ? "next" : s.status, note: s.note, answer: s.answer, submittedAt: s.submitted_at, closedAt: s.closed_at })),
    can: {
      plan: j.status === "open" && !client, cancel: client && j.status === "open", submit: builder && running && cur?.status === "accepted", review: client && cur?.status === "submitted",
      extend: client && running, end: client && late && cur?.status === "accepted", leave: builder && running && cur?.status === "accepted", problem: (client || builder) && running && ["accepted", "submitted"].includes(cur?.status),
    },
  });
}

// POST /api/build { company?, title, description, budget, days, place, placeNote, plot: { id, label }, where: { dim, x, y, z }, images }
export async function post(request, env) {
  const { sql, who } = await start(request, env, "post");
  const b = await readJson(request);
  let companyId = null;
  if (int(b.company)) {
    const c = (await ledBy(sql, who.xuid)).find((x) => x.id === int(b.company));
    if (!c) throw new HttpError(403, "Only the Founder or a Co-Founder can post a job for that company.");
    if (c.frozen) throw new HttpError(423, "That company is frozen by staff.");
    companyId = c.id;
  }
  const title = await clean(sql, b.title, 80, "Title");
  if (title.length < 4) throw new HttpError(400, "Say what you want built (at least 4 characters).");
  const description = await opt(sql, b.description, 1000, "Details");
  const budget = Math.round(Number(b.budget));
  if (!(budget >= BUILD_MIN && budget <= BUILD_MAX)) throw new HttpError(400, `The budget must be between ${dollars(BUILD_MIN)} and ${dollars(BUILD_MAX)}.`);
  const days = Number(b.days);
  if (!BUILD_DAYS.includes(days)) throw new HttpError(400, `Pick ${BUILD_DAYS.join(", ")} days.`);
  const place = Object.hasOwn(PLACES, b.place) ? b.place : "other";
  const plotId = place === "plot" && /^[\w-]{1,20}$/.test(String(b.plot?.id || "")) ? String(b.plot.id) : null;
  if (place === "plot" && !plotId) throw new HttpError(400, "Pick the plot. In game, stand in it and post the job from there.");
  const plotLabel = plotId ? await opt(sql, String(b.plot.label || "").slice(0, 60), 60, "Plot name") : "";
  const placeNote = await opt(sql, b.placeNote, 80, "Where");
  const w = b.where && typeof b.where === "object" && [b.where.x, b.where.y, b.where.z].every((v) => Number.isFinite(Number(v)) && Math.abs(Number(v)) < 3e7) ? b.where : null;
  const images = await pictures(sql, who, b.images);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM build_jobs WHERE client_xuid = ${who.xuid} AND status IN ('open', 'building')`;
  if (n >= MAX_OPEN_BUILDS) throw new HttpError(429, `You can have ${MAX_OPEN_BUILDS} build jobs going at once.`);
  const [r] = await sql`INSERT INTO build_jobs (client_xuid, client_name, client_company_id, title, description, budget_cents, days, place, place_note, plot_id, plot_label, dim, x, y, z, images)
    VALUES (${who.xuid}::text, ${who.name}::text, ${companyId}::bigint, ${title}::text, ${description}::text, ${budget}::bigint, ${days}::int, ${place}::text, ${placeNote}::text, ${plotId}::text, ${plotLabel}::text,
            ${w ? String(w.dim || "Overworld").slice(0, 20) : null}::text, ${w ? int(w.x) : null}::int, ${w ? int(w.y) : null}::int, ${w ? int(w.z) : null}::int, ${JSON.stringify(images)}::jsonb) RETURNING id`;
  const id = Number(r.id);
  const builders = await sql`SELECT owner_xuid FROM companies WHERE status = 'active' AND industry = ${BUILDER_INDUSTRY} AND institution IS NULL AND owner_xuid <> ${who.xuid} LIMIT 50`;
  await say(env, sql, builders.map((c) => c.owner_xuid), "New build job", `${title}, up to ${dollars(budget)}. Send your plan.`, id);
  return json({ ok: true, id, message: "Posted. Construction companies can send you plans now. You pay nothing until you approve one." });
}

// POST /api/build/:id/cancel   (the client, before a plan is approved)
export async function cancel(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "cancel");
  const j = await asClient(sql, who, params.id);
  const [r] = await sql`UPDATE build_jobs SET status = 'closed', closed_at = now(), note = 'The client took it down.' WHERE id = ${Number(j.id)} AND status = 'open' RETURNING id`;
  if (!r) throw new HttpError(409, "A company is already working on this job.");
  await declineOthers(env, sql, j, null, `The client took "${j.title}" down.`);
  return json({ ok: true, message: "Taken down." });
}
async function declineOthers(env, sql, j, winner, text) {
  const rows = await sql`UPDATE build_plans SET status = 'declined', updated_at = now() WHERE job_id = ${Number(j.id)} AND status IN ('sent', 'changes') AND id IS DISTINCT FROM ${winner}::bigint RETURNING by_xuid`;
  if (rows.length) await say(env, sql, [...new Set(rows.map((r) => r.by_xuid))], "Plan not chosen", text, j.id);
}

// POST /api/build/:id/plans { company, text, price, days, stages: [{ name, cents }] or [names], images }   (send a plan, or a new version of it)
export async function plan(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "plan");
  const b = await readJson(request);
  const j = await load(sql, params.id);
  if (j.status !== "open") throw new HttpError(409, "This job isn't open any more.");
  const c = await builderOf(sql, who, b.company);
  if (Number(j.client_company_id) === Number(c.id) || runsJob(j, who, await ledBy(sql, who.xuid))) throw new HttpError(400, "This is your own job, so your company can't take it.");
  const text = await clean(sql, b.text, 1500, "Plan");
  if (text.length < 10) throw new HttpError(400, "Describe what you'll build (at least 10 characters).");
  const price = Math.round(Number(b.price));
  if (!(price >= BUILD_MIN)) throw new HttpError(400, `The price must be at least ${dollars(BUILD_MIN)}.`);
  if (price > num(j.budget_cents)) throw new HttpError(400, `The budget is ${dollars(num(j.budget_cents))}. Your price can't be higher.`);
  const days = int(b.days);
  if (!(days >= 1 && days <= 60)) throw new HttpError(400, "Pick 1 to 60 days.");
  const raw = (Array.isArray(b.stages) ? b.stages : []).slice(0, MAX_STAGES + 1);
  const even = raw.length && raw.every((s) => typeof s === "string") ? splitPrice(price, raw.length) : null;   // the game sends names only: an even split
  const stages = [];
  for (const [i, s] of raw.entries()) stages.push({ name: await clean(sql, even ? s : s?.name, 40, "Stage name"), cents: even ? even[i] : Math.round(Number(s?.cents)) });
  const why = stagesProblem(stages, price);
  if (why) throw new HttpError(400, why);
  const [old] = await sql`SELECT images, status FROM build_plans WHERE job_id = ${Number(j.id)} AND company_id = ${Number(c.id)}`;
  if (old?.status === "declined") throw new HttpError(409, "The client turned your plan down.");
  const images = b.images === undefined && old ? old.images : await pictures(sql, who, b.images, old?.images || []);   // the game can't add pictures: keep the ones there
  const [r] = await sql`INSERT INTO build_plans (job_id, company_id, by_xuid, by_name, body, price_cents, days, stages, images)
    SELECT j.id, ${Number(c.id)}::bigint, ${who.xuid}::text, ${who.name}::text, ${text}::text, ${price}::bigint, ${days}::int, ${JSON.stringify(stages)}::jsonb, ${JSON.stringify(images)}::jsonb FROM build_jobs j WHERE j.id = ${Number(j.id)} AND j.status = 'open'
    ON CONFLICT (job_id, company_id) DO UPDATE SET by_xuid = EXCLUDED.by_xuid, by_name = EXCLUDED.by_name, body = EXCLUDED.body, price_cents = EXCLUDED.price_cents, days = EXCLUDED.days, stages = EXCLUDED.stages,
      images = EXCLUDED.images, version = build_plans.version + 1, status = 'sent', note = '', updated_at = now() WHERE build_plans.status IN ('sent', 'changes', 'withdrawn') RETURNING version`;
  if (!r) throw new HttpError(409, "This job isn't open any more.");
  await say(env, sql, await clientsOf(sql, j), r.version > 1 ? "Updated plan" : "New plan", `${c.name} would build "${j.title}" for ${dollars(price)} in ${days} day${days === 1 ? "" : "s"}.`, j.id);
  return json({ ok: true, message: `Sent to ${clientName(j)}. You'll hear when they answer.` });
}

async function planOf(sql, j, id) {
  const [p] = await sql`SELECT p.*, c.name AS company FROM build_plans p JOIN companies c ON c.id = p.company_id WHERE p.id = ${int(id)}::bigint AND p.job_id = ${Number(j.id)}`;
  if (!p) throw new HttpError(404, "That plan doesn't exist.");
  return p;
}
// POST /api/build/:id/plans/:pid/changes { note }   (the client)
export async function changes(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "changes");
  const j = await asClient(sql, who, params.id), p = await planOf(sql, j, params.pid);
  const note = await clean(sql, (await readJson(request)).note, 300, "What to change");
  if (note.length < 4) throw new HttpError(400, "Say what you'd like changed.");
  const [r] = await sql`UPDATE build_plans SET status = 'changes', note = ${note}::text, updated_at = now() WHERE id = ${Number(p.id)} AND status = 'sent'
                          AND EXISTS (SELECT 1 FROM build_jobs WHERE id = ${Number(j.id)} AND status = 'open') RETURNING id`;
  if (!r) throw new HttpError(409, "That plan can't be changed right now.");
  await say(env, sql, await leadsOf(sql, Number(p.company_id)), "Changes to your plan", `${clientName(j)}: ${note}`, j.id);
  return json({ ok: true, message: `Asked ${p.company} for changes.` });
}
// POST /api/build/:id/plans/:pid/decline   (the client)
export async function decline(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "decline");
  const j = await asClient(sql, who, params.id), p = await planOf(sql, j, params.pid);
  const [r] = await sql`UPDATE build_plans SET status = 'declined', updated_at = now() WHERE id = ${Number(p.id)} AND status IN ('sent', 'changes') RETURNING id`;
  if (!r) throw new HttpError(409, "That plan was already handled.");
  await say(env, sql, await leadsOf(sql, Number(p.company_id)), "Plan not chosen", `${clientName(j)} turned down your plan for "${j.title}".`, j.id);
  return json({ ok: true, message: "Turned down." });
}
// POST /api/build/:id/plans/:pid/withdraw   (the company)
export async function withdraw(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "withdraw");
  const j = await load(sql, params.id), p = await planOf(sql, j, params.pid);
  if (!(await ledBy(sql, who.xuid)).some((c) => c.id === Number(p.company_id))) throw new HttpError(403, "Only the company that sent it can do that.");
  const [r] = await sql`UPDATE build_plans SET status = 'withdrawn', updated_at = now() WHERE id = ${Number(p.id)} AND status IN ('sent', 'changes') RETURNING id`;
  if (!r) throw new HttpError(409, "That plan was already handled.");
  return json({ ok: true, message: "Plan taken back." });
}

// POST /api/build/:id/plans/:pid/approve { version }   (the client): hires the company. The whole price is held by the bank from now on.
export async function approve(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "approve");
  const j = await asClient(sql, who, params.id), p = await planOf(sql, j, params.pid);
  const version = int((await readJson(request)).version);
  if (j.status !== "open") throw new HttpError(409, "This job already has a company.");
  if (p.status !== "sent") throw new HttpError(409, p.status === "changes" ? "Wait for the company's new plan first." : "That plan was already handled.");
  if (version !== p.version) throw new HttpError(409, "The company just changed this plan. Look at it again first.");
  const c = await loadActive(sql, Number(p.company_id));
  await assertBanked(sql, Number(c.id), c.name);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM build_jobs WHERE company_id = ${Number(c.id)} AND status = 'building'`;
  if (n >= MAX_BUILDS_AT_ONCE) throw new HttpError(409, `${c.name} is already working on ${MAX_BUILDS_AT_ONCE} builds. Try again when one is finished.`);
  const payer = j.client_company_id ? await companyAccount(sql, Number(j.client_company_id), clientName(j)) : (await playerAccounts(sql, who.xuid)).checking;
  const price = num(p.price_cents);
  // One statement: lock the open job and this version of the plan, take the money, hire the company and write a contract per stage.
  const [r] = await sql`
    WITH l AS (SELECT id FROM build_jobs WHERE id = ${Number(j.id)}::bigint AND status = 'open' FOR UPDATE),
    p AS (SELECT * FROM build_plans WHERE id = ${Number(p.id)}::bigint AND status = 'sent' AND version = ${version}::int AND EXISTS (SELECT 1 FROM l) FOR UPDATE),
    d AS (UPDATE bank_accounts SET balance_cents = balance_cents - ${price}::bigint WHERE id = ${Number(payer.id)}::bigint AND balance_cents >= ${price}::bigint AND EXISTS (SELECT 1 FROM p) RETURNING id, balance_cents),
    t AS (INSERT INTO bank_tx (account_id, cents, balance_after, kind, memo) SELECT id, ${-price}::bigint, balance_cents, 'build job', ${`Build job #${j.id} by ${c.name}: ${j.title}`.slice(0, 140)}::text FROM d RETURNING 1),
    u AS (UPDATE build_jobs SET status = 'building', company_id = ${Number(c.id)}::bigint, plan_id = ${Number(p.id)}::bigint, price_cents = ${price}::bigint, started_at = now(), deadline_at = now() + make_interval(days => ${p.days}::int)
           WHERE id = ${Number(j.id)}::bigint AND EXISTS (SELECT 1 FROM d) RETURNING id),
    a AS (UPDATE build_plans SET status = 'approved', updated_at = now() WHERE id = ${Number(p.id)}::bigint AND EXISTS (SELECT 1 FROM d) RETURNING id),
    k AS (INSERT INTO bank_contracts (company_id, client_xuid, posted_by, title, description, pay_cents, days, status, payee_company_id, contractor_name, accepted_at, deadline_at, build_job_id, stage)
          SELECT ${j.client_company_id ? Number(j.client_company_id) : null}::bigint, ${j.client_company_id ? null : j.client_xuid}::text, ${clientName(j)}::text, left(${j.title}::text || ': ' || (s.v->>'name'), 140), s.v->>'name', (s.v->>'cents')::bigint, ${p.days}::int, 'accepted',
                 ${Number(c.id)}::bigint, ${c.name}::text, now(), now() + make_interval(days => ${p.days}::int), ${Number(j.id)}::bigint, s.i::int
            FROM p, jsonb_array_elements(p.stages) WITH ORDINALITY AS s(v, i) WHERE EXISTS (SELECT 1 FROM d) RETURNING 1)
    SELECT (SELECT count(*) FROM u)::int AS ok, (SELECT count(*) FROM p)::int AS plan`;
  if (!r?.ok) {
    if (!r?.plan) throw new HttpError(409, "This job or plan just changed. Look at it again.");
    throw new HttpError(409, j.client_company_id ? `${clientName(j)}'s account needs ${dollars(price)}. Add money in #Bank > Business first.` : `You need ${dollars(price)} in your checking account. Deposit it at the bank first.`);
  }
  await declineOthers(env, sql, j, Number(p.id), `The client chose another company for "${j.title}".`);
  await say(env, sql, await leadsOf(sql, Number(c.id)), "You're hired", `${clientName(j)} approved your plan for "${j.title}". ${dollars(price)} is held by the bank and paid stage by stage.`, j.id);
  return json({ ok: true, message: `${c.name} is hired. ${dollars(price)} is held by the bank, and each stage is paid when you approve it.` });
}

// ---------- while it's being built ----------
// contracts.js asks this before a stage is marked finished
export async function assertCanSubmit(sql, k) {
  const j = await load(sql, k.build_job_id);
  if (j.status !== "building") throw new HttpError(409, "This job is over.");
  const [before] = await sql`SELECT description FROM bank_contracts WHERE build_job_id = ${Number(j.id)} AND stage < ${k.stage}::int AND status IN ('accepted', 'submitted', 'disputed') ORDER BY stage LIMIT 1`;
  if (before) throw new HttpError(409, `Finish "${before.description}" first.`);
  const paper = Number(k.stage) === 1 ? await paperFor(sql, j) : null;
  if (paper && !paper.ok) throw new HttpError(409, paper.text);
}
// contracts.js tells this after a stage was paid
export async function stageClosed(env, sql, k) {
  const id = Number(k.build_job_id);
  const [j] = await sql`UPDATE build_jobs SET status = 'done', closed_at = now() WHERE id = ${id} AND status = 'building'
                         AND NOT EXISTS (SELECT 1 FROM bank_contracts WHERE build_job_id = ${id} AND status IN ('accepted', 'submitted', 'disputed')) RETURNING *`;
  const leads = await leadsOf(sql, Number(k.payee_company_id));
  if (!j) { await say(env, sql, leads, "Stage paid", `${dollars(num(k.pay_cents))} for "${k.description}" is in ${k.contractor_name}'s account. You can start the next stage.`, id); return; }
  await say(env, sql, leads, "Build finished", `"${j.title}" is done and the last ${dollars(num(k.pay_cents))} is paid.`, id);
  await say(env, sql, await clientsOf(sql, j), "Your build is finished", `"${j.title}" is done. You can review ${k.contractor_name} on its company page.`, id);
  const { postTimeline } = await import("./feed.js");
  await postTimeline(sql, { kind: "business", xuid: null, name: k.contractor_name, title: "finished a build", detail: j.title, icon: "business", dedupe: `build:${id}` }).catch(() => {});
}
// Ends a running job: the stages nobody finished are refunded to the client. (Safe to run again: the cron does, in case it was cut off.)
export async function endJob(env, sql, id, why) {
  const [j] = await sql`UPDATE build_jobs SET status = 'ended', closed_at = now(), note = ${why}::text WHERE id = ${id}::bigint AND status = 'building' RETURNING *`;
  const back = await refundRest(env, sql, id, why);
  if (j) await say(env, sql, [...(await clientsOf(sql, j)), ...(await leadsOf(sql, Number(j.company_id)))], "Build job ended", `"${j.title}": ${why}${back ? ` ${dollars(back)} went back to the client.` : ""}`, id);
  return back;
}
async function refundRest(env, sql, id, why) {
  let back = 0;
  const left = await sql`SELECT k.*, COALESCE(c.name, k.posted_by) AS company FROM bank_contracts k LEFT JOIN companies c ON c.id = k.company_id WHERE k.build_job_id = ${id}::bigint AND k.status = 'accepted'`;
  for (const k of left) if (await refund(env, sql, k, ["accepted"], "cancelled", why)) back += num(k.pay_cents);
  return back;
}
const current = async (sql, id) => (await sql`SELECT * FROM bank_contracts WHERE build_job_id = ${id}::bigint AND status IN ('accepted', 'submitted', 'disputed') ORDER BY stage LIMIT 1`)[0];

// POST /api/build/:id/extend { days }   (the client gives the company more time)
export async function extend(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "extend");
  const j = await asClient(sql, who, params.id), days = int((await readJson(request)).days);
  if (!(days >= 1 && days <= 30)) throw new HttpError(400, "Give 1 to 30 more days.");
  const [r] = await sql`UPDATE build_jobs SET deadline_at = GREATEST(deadline_at, now()) + make_interval(days => ${days}::int), late_told = false WHERE id = ${Number(j.id)} AND status = 'building'
                          AND deadline_at < now() + interval '90 days' RETURNING company_id, deadline_at`;
  if (!r) throw new HttpError(409, "This job can't get more time.");
  await say(env, sql, await leadsOf(sql, Number(r.company_id)), "More time", `${clientName(j)} gave you ${days} more day${days === 1 ? "" : "s"} for "${j.title}".`, j.id);
  return json({ ok: true, message: `Done. They have until ${new Date(r.deadline_at).toUTCString().slice(0, 16)}.` });
}
// POST /api/build/:id/end   (the client, once the company is out of time)
export async function end(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "end");
  const j = await asClient(sql, who, params.id), k = await current(sql, Number(j.id));
  if (j.status !== "building") throw new HttpError(409, "This job isn't running.");
  if (k && k.status !== "accepted") throw new HttpError(409, k.status === "submitted" ? "Answer the finished stage first." : "Staff are deciding about this job.");
  if (new Date(j.deadline_at) > new Date()) throw new HttpError(409, "The company still has time. If something is wrong, report a problem and staff will decide.");
  const back = await endJob(env, sql, Number(j.id), "The company ran out of time, so the client ended it.");
  return json({ ok: true, message: `Ended. ${dollars(back)} is back in ${j.client_company_id ? "the company's account" : "your checking"}.` });
}
// POST /api/build/:id/leave   (the company gives the job up; what isn't paid yet goes back to the client)
export async function leave(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "leave");
  const j = await load(sql, params.id);
  if (j.status !== "building" || !(await ledBy(sql, who.xuid)).some((c) => c.id === Number(j.company_id))) throw new HttpError(403, "Only the company working on this can do that.");
  const k = await current(sql, Number(j.id));
  if (k && k.status !== "accepted") throw new HttpError(409, k.status === "submitted" ? "The client is looking at a finished stage. Wait for the answer first." : "Staff are deciding about this job.");
  await endJob(env, sql, Number(j.id), `${j.builder} left the job.`);
  return json({ ok: true, message: "You left the job. What wasn't paid yet went back to the client." });
}
// POST /api/build/:id/problem { reason }   (either side: staff decide about the current stage, Control Panel > Economy)
export async function problem(request, env, ctx, url, params) {
  const { sql, who } = await start(request, env, "problem");
  const j = await load(sql, params.id), led = await ledBy(sql, who.xuid);
  const client = runsJob(j, who, led), builder = led.some((c) => c.id === Number(j.company_id));
  if (j.status !== "building" || !(client || builder)) throw new HttpError(403, "Only the client and the company can do that.");
  const reason = await clean(sql, (await readJson(request)).reason, 300, "Problem");
  if (reason.length < 4) throw new HttpError(400, "Say what's wrong.");
  const k = await current(sql, Number(j.id));
  const [r] = k ? await sql`UPDATE bank_contracts SET status = 'disputed', submitted_at = COALESCE(submitted_at, now()), answer = CASE WHEN ${client} THEN ${reason}::text ELSE answer END, note = CASE WHEN ${client} THEN note ELSE ${reason}::text END
                              WHERE id = ${Number(k.id)} AND status IN ('accepted', 'submitted') RETURNING id` : [];
  if (!r) throw new HttpError(409, "Staff are already deciding about this job.");
  await say(env, sql, client ? await leadsOf(sql, Number(j.company_id)) : await clientsOf(sql, j), "Problem reported", `${client ? clientName(j) : j.builder} reported a problem with "${j.title}". Staff will decide who gets the money for this stage.`, j.id);
  return json({ ok: true, message: "Reported. Staff will decide who gets the money for this stage." });
}

// ---------- for the game server (added to /api/plugin/bank/cards) ----------
// { sites: [{ job, title, company, plot, client, crew: [xuid] }] }: who may build on which plot because they were hired
export async function pluginInfo(sql) {
  const rows = await sql`SELECT j.id, j.title, j.plot_id, j.client_xuid, c.name AS company, c.owner_xuid,
      (SELECT COALESCE(array_agg(xuid), '{}') FROM (SELECT xuid FROM company_members WHERE company_id = c.id AND role = 'cofounder' UNION SELECT xuid FROM company_employees WHERE company_id = c.id) t) AS team
    FROM build_jobs j JOIN companies c ON c.id = j.company_id AND c.status = 'active' WHERE j.status = 'building' AND j.plot_id IS NOT NULL LIMIT 500`;
  return { sites: rows.map((r) => ({ job: Number(r.id), title: r.title, company: r.company, plot: r.plot_id, client: r.client_xuid, crew: [...new Set([r.owner_xuid, ...(r.team || [])])] })) };
}

// Every few minutes: close jobs nobody took, end jobs whose company closed, finish refunds that were cut off, remind late ones.
export async function cron(env) {
  const sql = getDb(env);
  const old = await sql`UPDATE build_jobs SET status = 'closed', closed_at = now(), note = 'Nobody was hired in time.' WHERE status = 'open' AND created_at < now() - make_interval(days => ${BUILD_OPEN_DAYS}::int) RETURNING *`;
  for (const j of old) {
    await say(env, sql, await clientsOf(sql, j), "Build job closed", `"${j.title}" was open for ${BUILD_OPEN_DAYS} days, so it closed. You can post it again.`, j.id);
    await declineOthers(env, sql, j, null, `"${j.title}" closed without hiring anyone.`);
  }
  const gone = await sql`SELECT j.id FROM build_jobs j LEFT JOIN companies c ON c.id = j.company_id WHERE j.status = 'building' AND (c.id IS NULL OR c.status <> 'active')
                           AND NOT EXISTS (SELECT 1 FROM bank_contracts k WHERE k.build_job_id = j.id AND k.status IN ('submitted', 'disputed')) LIMIT 20`;
  for (const j of gone) await endJob(env, sql, Number(j.id), "The construction company closed.");
  const cut = await sql`SELECT DISTINCT j.id, j.note FROM build_jobs j JOIN bank_contracts k ON k.build_job_id = j.id WHERE j.status = 'ended' AND k.status = 'accepted' LIMIT 20`;
  for (const j of cut) await refundRest(env, sql, Number(j.id), j.note);
  const finished = await sql`UPDATE build_jobs j SET status = 'done', closed_at = now() WHERE j.status = 'building' AND j.started_at < now() - interval '10 minutes'
                               AND NOT EXISTS (SELECT 1 FROM bank_contracts k WHERE k.build_job_id = j.id AND k.status IN ('accepted', 'submitted', 'disputed')) RETURNING id`;
  if (finished.length) console.log("build jobs closed by the cron:", finished.length);
  const late = await sql`UPDATE build_jobs SET late_told = true WHERE status = 'building' AND NOT late_told AND deadline_at < now() RETURNING *`;
  for (const j of late) await say(env, sql, await clientsOf(sql, j), "Build is late", `The time for "${j.title}" is up. Give the company more time, or end the job and get back what isn't paid yet.`, j.id);
}

export const routes = [
  ["GET", "/api/build", list],
  ["POST", "/api/build", post],
  ["GET", "/api/build/:id", view],
  ["POST", "/api/build/:id/cancel", cancel],
  ["POST", "/api/build/:id/plans", plan],
  ["POST", "/api/build/:id/plans/:pid/changes", changes],
  ["POST", "/api/build/:id/plans/:pid/decline", decline],
  ["POST", "/api/build/:id/plans/:pid/withdraw", withdraw],
  ["POST", "/api/build/:id/plans/:pid/approve", approve],
  ["POST", "/api/build/:id/extend", extend],
  ["POST", "/api/build/:id/end", end],
  ["POST", "/api/build/:id/leave", leave],
  ["POST", "/api/build/:id/problem", problem],
];
