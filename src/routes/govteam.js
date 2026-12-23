// People who work for the government (the Government app, and /government in game): jobs, applications, the team and its pay.
// An agency's people live in the same tables as a company's (company_employees, company_jobs, company_applications) so the
// bank, the DMV desk and automatic payday work for them, but it's all run here: an agency is never shown in Galaxy Business.
//   * The director and officials who manage agencies post jobs, answer applications, hire, change pay and let people go.
//   * Pay comes from the agency's own account (its fees and the budget's weekly funding), never from a person.
//   * Only the government sets the director's pay. Officials get a salary from the budget instead (gov_officials).
import { json, HttpError } from "../lib/http.js";
import { MAX_STAFF, MAX_JOBS, MAX_JOB_QUESTIONS } from "../../public/js/gov-math.js";
import { MAX_WAGE } from "../../public/js/stock-math.js";
import { clean, dollars } from "./stocks.js";
import { num, tell } from "./bank.js";
import { recordHire, onLeave } from "./bizteam.js";
import { payrollFor } from "./companies.js";
import { govLog } from "./budget.js";
import { agencyAct, agencyRole, findPlayer, opt, idOf, act } from "./government.js";

const link = (id) => `/gov#/agencies/${id}`;
const wageOf = (v) => {
  const n = Math.round(Number(v) || 0);
  if (!(n >= 0 && n <= MAX_WAGE)) throw new HttpError(400, `Pay is between $0 and ${dollars(MAX_WAGE)} a day.`);
  return n;
};
async function roomFor(sql, a, xuid) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_employees WHERE company_id = ${a.id} AND xuid <> ${xuid}`;
  if (n >= MAX_STAFF) throw new HttpError(400, `An agency can have up to ${MAX_STAFF} people.`);
}
// nobody sets their own pay; the director's is up to the government
function payRule(a, who, access, xuid) {
  if (access.powers.has("agencies")) return;
  if (xuid === who.xuid || xuid === a.head_xuid) throw new HttpError(403, "Only the government sets the director's pay.");
}

// What the people who run an agency see on its Team tab (government.js agencyView)
export async function teamOf(sql, id) {
  const [people, applications, [c]] = await Promise.all([
    sql`SELECT name, title, wage_cents, hired_at FROM company_employees WHERE company_id = ${id} ORDER BY hired_at`,
    sql`SELECT p.id, p.name, p.message, p.answers, p.created_at, j.title, j.wage_cents FROM company_applications p JOIN company_jobs j ON j.id = p.job_id
         WHERE p.company_id = ${id} AND p.status = 'pending' ORDER BY p.id LIMIT 50`,
    sql`SELECT auto_payroll, last_payroll_at FROM companies WHERE id = ${id}`,
  ]);
  const next = c?.last_payroll_at ? new Date(new Date(c.last_payroll_at).getTime() + 864e5) : null;
  return {
    people: people.map((e) => ({ name: e.name, title: e.title || "Clerk", wage: num(e.wage_cents), since: e.hired_at })),
    applications: applications.map((p) => ({ id: Number(p.id), name: p.name, message: p.message || "", answers: Array.isArray(p.answers) ? p.answers : [], job: p.title, wage: num(p.wage_cents), at: p.created_at })),
    payday: { total: people.reduce((s, e) => s + num(e.wage_cents), 0), next: next && next > new Date() ? next.toISOString() : null, last: c?.last_payroll_at || null, auto: Boolean(c?.auto_payroll) },
  };
}

// POST /api/government/agencies/:id/team { name, title, wage }   hires someone, or changes their title and pay
export async function teamSave(request, env, ctx, url, params) {
  const { sql, who, access, body, a } = await agencyAct(request, env, params);
  const p = await findPlayer(sql, body.name);
  payRule(a, who, access, p.xuid);
  const title = (await opt(sql, body.title, 24, "Title")) || "Clerk", wage = wageOf(body.wage);
  await roomFor(sql, a, p.xuid);
  const [row] = await sql`INSERT INTO company_employees (company_id, xuid, name, title, wage_cents) VALUES (${a.id}::bigint, ${p.xuid}::text, ${p.gamertag}::text, ${title}::text, ${wage}::bigint)
            ON CONFLICT (company_id, xuid) DO UPDATE SET title = EXCLUDED.title, wage_cents = EXCLUDED.wage_cents, name = EXCLUDED.name RETURNING (xmax = 0) AS fresh`;
  await recordHire(sql, { companyId: a.id, xuid: p.xuid, name: p.gamertag, title });
  await govLog(sql, a.id, who.name, row.fresh ? "hired" : "changed a job", `${p.gamertag}: ${title}, ${dollars(wage)} a day`);
  if (row.fresh && p.xuid !== who.xuid) await tell(env, sql, p.xuid, `You work at ${a.name} now`, `You're ${title}${wage ? `, paid ${dollars(wage)} a day` : ""}. Answer applications in the Government app or with /government in game.`, `gov-hire-${a.id}`, link(a.id));
  return json({ ok: true, message: row.fresh ? `${p.gamertag} works at ${a.name} now.` : `${p.gamertag}'s job is saved.` });
}
// POST /api/government/agencies/:id/team/remove { name }   (people can also leave by themselves)
export async function teamRemove(request, env, ctx, url, params) {
  const { sql, who, body, a, role } = await agencyAct(request, env, params, "staff");
  const name = String(body.name || "").trim(), self = name.toLowerCase() === String(who.name || "").toLowerCase();
  if (role !== "lead" && !self) throw new HttpError(403, `Only the director of ${a.name} and the government can do that.`);
  const [gone] = await sql`DELETE FROM company_employees WHERE company_id = ${a.id} AND lower(name) = lower(${name}) RETURNING name, xuid`;
  if (!gone) throw new HttpError(404, "That person doesn't work here.");
  await onLeave(env, sql, a, gone.xuid, self ? "left" : "fired");
  await govLog(sql, a.id, who.name, self ? "left" : "let go", gone.name);
  if (!self) await tell(env, sql, gone.xuid, `You don't work at ${a.name} any more`, "Other agencies may be hiring. Look at Government jobs in the Government app.", `gov-hire-${a.id}`, "/gov#/home");
  return json({ ok: true, message: self ? `You left ${a.name}.` : `${gone.name} doesn't work here any more.` });
}

// POST /api/government/agencies/:id/jobs { title, wage, description, questions }   or   { id, close: true }
export async function jobSave(request, env, ctx, url, params) {
  const { sql, who, body, a } = await agencyAct(request, env, params);
  if (body.close) {
    const [done] = await sql`UPDATE company_jobs SET open = false WHERE company_id = ${a.id} AND id = ${idOf(body.id)}::bigint AND open RETURNING id, title`;
    if (!done) throw new HttpError(404, "That job isn't open.");
    await sql`UPDATE company_applications SET status = 'declined', decided_at = now() WHERE job_id = ${Number(done.id)} AND status = 'pending'`;
    await govLog(sql, a.id, who.name, "job closed", done.title);
    return json({ ok: true, message: `${done.title} isn't open any more.` });
  }
  const title = await clean(sql, body.title || "", 24, "Title");
  if (title.length < 2) throw new HttpError(400, "Give the job a title.");
  const wage = wageOf(body.wage), description = await opt(sql, body.description, 120, "What they do"), questions = [];
  for (const q of (Array.isArray(body.questions) ? body.questions : []).slice(0, MAX_JOB_QUESTIONS)) { const t = await opt(sql, q, 100, "Question"); if (t) questions.push(t); }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_jobs WHERE company_id = ${a.id} AND open`;
  if (n >= MAX_JOBS) throw new HttpError(400, `An agency can have ${MAX_JOBS} open jobs at once.`);
  await sql`INSERT INTO company_jobs (company_id, title, wage_cents, description, referral_cents, questions) VALUES (${a.id}::bigint, ${title}::text, ${wage}::bigint, ${description}::text, 0, ${JSON.stringify(questions)}::jsonb)`;
  await govLog(sql, a.id, who.name, "job posted", title);
  return json({ ok: true, message: `${title} is open. Everyone sees it under Government jobs.` });
}
// POST /api/government/jobs/:id/apply { message, answers }
export async function jobApply(request, env, ctx, url, params) {
  const { sql, who, gov, access, body } = await act(request, env, null);
  const [job] = await sql`SELECT j.id, j.title, j.questions, a.company_id, a.head_xuid, c.name, c.owner_xuid FROM company_jobs j JOIN gov_agencies a ON a.company_id = j.company_id JOIN companies c ON c.id = a.company_id
                           WHERE j.id = ${idOf(params.id)} AND j.open AND a.gov_id = ${gov.id} AND c.status = 'active'`;
  if (!job) throw new HttpError(404, "That job isn't open any more.");
  const id = Number(job.company_id);
  if (await agencyRole(sql, { id, head_xuid: job.head_xuid }, who, access)) throw new HttpError(400, `You already work with ${job.name}.`);
  const message = await opt(sql, body.message, 140, "Message"), answers = [];
  for (const [i, q] of (Array.isArray(job.questions) ? job.questions : []).entries()) {
    const t = await opt(sql, Array.isArray(body.answers) ? body.answers[i] : "", 200, "Answer");
    if (!t) throw new HttpError(400, `Answer every question on the form: "${q}"`);
    answers.push({ q, a: t });
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM company_applications WHERE xuid = ${who.xuid} AND status = 'pending'`;
  if (n >= 10) throw new HttpError(400, "You have 10 applications waiting. Wait for answers first.");
  const [made] = await sql`INSERT INTO company_applications (job_id, company_id, xuid, name, message, answers) VALUES (${Number(job.id)}::bigint, ${id}::bigint, ${who.xuid}::text, ${who.name}::text, ${message}::text, ${JSON.stringify(answers)}::jsonb) ON CONFLICT (job_id, xuid) DO NOTHING RETURNING id`;
  if (!made) throw new HttpError(409, "You already applied for this job.");
  await tell(env, sql, job.head_xuid || job.owner_xuid, `${who.name} applied to be ${job.title}`, `At ${job.name}. Answer it on the Desk.`, `gov-apply-${id}`, "/gov#/desk");
  return json({ ok: true, message: `Application sent for ${job.title}. ${job.name} will answer you.` });
}
// POST /api/government/applications/:id { action: "approve" | "deny", answer }
export async function applicationAnswer(request, env, ctx, url, params) {
  const x = await act(request, env, null), { sql, who, gov, access, body } = x;
  const [p] = await sql`SELECT p.id, p.xuid, p.name, j.title, j.wage_cents, a.company_id, a.head_xuid, c.name AS agency FROM company_applications p JOIN company_jobs j ON j.id = p.job_id
                          JOIN gov_agencies a ON a.company_id = p.company_id JOIN companies c ON c.id = a.company_id
                         WHERE p.id = ${idOf(params.id)} AND a.gov_id = ${gov.id} AND c.status = 'active'`;
  if (!p) throw new HttpError(404, "That application isn't here.");
  const a = { id: Number(p.company_id), name: p.agency, head_xuid: p.head_xuid };
  if ((await agencyRole(sql, a, who, access)) !== "lead") throw new HttpError(403, `Only the director of ${a.name} and the government can hire.`);
  if (!["approve", "deny"].includes(body.action)) throw new HttpError(400, "Unknown action.");
  const yes = body.action === "approve", note = await opt(sql, body.answer, 200, "Your answer");
  if (yes) { payRule(a, who, access, p.xuid); await roomFor(sql, a, p.xuid); }
  const [done] = await sql`
    WITH d AS (UPDATE company_applications SET status = ${yes ? "accepted" : "declined"}::text, note = ${note}::text, decided_at = now() WHERE id = ${Number(p.id)} AND status = 'pending' RETURNING id),
    e AS (INSERT INTO company_employees (company_id, xuid, name, title, wage_cents) SELECT ${a.id}::bigint, ${p.xuid}::text, ${p.name}::text, ${p.title}::text, ${num(p.wage_cents)}::bigint FROM d WHERE ${yes}::boolean
          ON CONFLICT (company_id, xuid) DO UPDATE SET title = EXCLUDED.title, wage_cents = EXCLUDED.wage_cents RETURNING 1)
    SELECT id FROM d`;
  if (!done) throw new HttpError(409, "It was already answered.");
  if (!yes) {
    await tell(env, sql, p.xuid, `${a.name} said no for ${p.title}`, note || "Thanks for applying. Other agencies may be hiring.", `gov-app-${p.id}`, "/gov#/home");
    return json({ ok: true, message: `Told ${p.name} no.` });
  }
  await recordHire(sql, { companyId: a.id, xuid: p.xuid, name: p.name, title: p.title });
  await govLog(sql, a.id, who.name, "hired", `${p.name}: ${p.title}, ${dollars(num(p.wage_cents))} a day`);
  await tell(env, sql, p.xuid, `You're hired at ${a.name}!`, `You're ${p.title}${num(p.wage_cents) ? `, paid ${dollars(num(p.wage_cents))} a day` : ""}.${note ? ` ${note}` : ""}`, `gov-app-${p.id}`, link(a.id));
  return json({ ok: true, message: `${p.name} works at ${a.name} now.` });
}

// POST /api/government/agencies/:id/payday { auto?: true | false }   pays everyone now (once a day), or switches automatic payday
export async function payday(request, env, ctx, url, params) {
  const { sql, who, body, a } = await agencyAct(request, env, params);
  if (typeof body.auto === "boolean") {
    await sql`UPDATE companies SET auto_payroll = ${body.auto}::boolean, auto_payroll_tried_at = NULL WHERE id = ${a.id}`;
    await govLog(sql, a.id, who.name, "automatic payday", body.auto ? "on" : "off");
    return json({ ok: true, message: body.auto ? `Automatic payday is on. The team is paid once a day from ${a.name}'s account.` : "Automatic payday is off." });
  }
  const [c] = await sql`SELECT * FROM companies WHERE id = ${a.id} AND status = 'active'`;
  const { n, total } = await payrollFor(env, sql, c, who.name);
  return json({ ok: true, message: `Paid ${dollars(total)} to ${n} ${n === 1 ? "person" : "people"}.` });
}

export const routes = [
  ["POST", "/api/government/agencies/:id/team", teamSave],
  ["POST", "/api/government/agencies/:id/team/remove", teamRemove],
  ["POST", "/api/government/agencies/:id/jobs", jobSave],
  ["POST", "/api/government/agencies/:id/payday", payday],
  ["POST", "/api/government/jobs/:id/apply", jobApply],
  ["POST", "/api/government/applications/:id", applicationAnswer],
];
