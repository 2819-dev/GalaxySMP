// Galaxy Business workspace tools: the everyday tools for running a company.
//   Tasks board (Kanban), Goals (OKRs), Notes and documents, Calendar, CRM, Expenses and budgets, Announcements, Activity feed.
//
// Who may do what is decided here, from the person's place in the company (Founder, Co-Founder, Manager, Accountant, Recruiter,
// Marketing, other employees) using the same role model as the team tools (permsOf in bizteam.js). The browser only hides buttons.
//   * Only the company's team (Founder, Co-Founders, employees) can use the tools. Shareholders can't.
//   * "lead" = Founder, Co-Founder or Manager. "finance" = anyone who may read the ledger (Founder, Co-Founder, Accountant).
//     "crm" = lead or Marketing.
// Nothing in here moves money. Expenses and budgets are bookkeeping only.
import { getDb } from "../lib/db.js";
import { json, readJson, HttpError } from "../lib/http.js";
import { limit as rateLimit } from "../lib/ratelimit.js";
import { checkMessage, compileWordList, findProfanity } from "../lib/filter.js";
import { me, linked, loadActive } from "./stocks.js";
import { permsOf, tell } from "./bizteam.js";
import { spot } from "../../public/js/stock-math.js";

const DAY = 864e5, WEEK = 7 * DAY;
export const LIMITS = {
  openTasks: 300, doneKept: 200, checklist: 10, labels: 5, commentsPerTask: 200,
  goals: 40, activeGoals: 30, keyResults: 5, notes: 100, folders: 20, versions: 10, noteBody: 20000,
  events: 300, contacts: 500, contactNotes: 100, expenses: 5000, budgets: 12, announcements: 100, pinned: 3, log: 500,
  maxCents: 10_000_000_000,   // $100,000,000 per entry
};
export const STATUSES = ["todo", "doing", "review", "done"];
export const PRIORITIES = ["low", "normal", "high", "urgent"];
export const STAGES = ["lead", "talking", "quote", "won", "lost"];
export const EXPENSE_CATEGORIES = ["Supplies", "Marketing", "Wages", "Rent", "Tools", "Travel", "Fees", "Other"];
export const INCOME_CATEGORIES = ["Sales", "Services", "Investment", "Other"];
export const METRICS = {
  share_price: { name: "Share price", unit: "$" },
  followers: { name: "Followers", unit: "" },
  rating: { name: "Customer rating", unit: "stars" },
  revenue_30d: { name: "Revenue, last 30 days", unit: "$" },
  holders: { name: "Shareholders", unit: "" },
};

// ---------- who is who ----------
export function capsOf(p) {
  const team = p.role === "founder" || p.role === "cofounder" || p.role === "employee";
  const lead = team && (p.role !== "employee" || p.jobRole === "manager");
  return {
    team,
    lead,
    finance: team && p.perms.has("ledger"),
    crm: team && (lead || p.jobRole === "marketing"),
    announce: lead,
  };
}
async function gate(request, env, params, need = null) {
  const sql = getDb(env);
  const who = linked(await me(request, env, sql));
  const c = await loadActive(sql, Number(params.id));
  const p = await permsOf(sql, c, who.xuid);
  const caps = capsOf(p);
  if (!caps.team) throw new HttpError(403, "The workspace tools are for the company's team: the Founder, Co-Founders and employees.");
  if (need && !caps[need]) {
    const why = { finance: "Only the Founder, Co-Founders and Accountants can see the books.", crm: "Customers and leads are for the Founder, Co-Founders, Managers and Marketing.", lead: "Only the Founder, Co-Founders and Managers can do that.", announce: "Only the Founder, Co-Founders and Managers can post announcements." };
    throw new HttpError(403, why[need] || "Your job role can't do that.");
  }
  return { sql, who, c, id: Number(c.id), role: p.role, jobRole: p.jobRole, perms: p.perms, caps };
}
// A route: signed in + on the team (+ a capability). Writes are rate limited per person.
const R = (need, write, fn) => async (request, env, ctx, url, params) => {
  const g = await gate(request, env, params, need);
  if (write) await rateLimit(env, "POLL_LIMITER", `bztool:${g.who.user.id}`);
  g.env = env; g.request = request; g.url = url; g.params = params;
  return fn(g);
};
const body = (g, max = 40_000) => readJson(g.request, max);

// Everyone on the team: the Founder, Co-Founders (with shares) and employees.
async function teamMembers(sql, c) {
  const rows = await sql`
    SELECT xuid, name, min(rank)::int AS rank FROM (
      SELECT ${c.owner_xuid}::text AS xuid, ${c.owner_name}::text AS name, 0 AS rank
      UNION ALL SELECT e.xuid, e.name, 2 FROM company_employees e WHERE e.company_id = ${Number(c.id)}::bigint
      UNION ALL SELECT m.xuid, m.name, 1 FROM company_members m JOIN stock_holdings h ON h.company_id = m.company_id AND h.xuid = m.xuid AND h.shares > 0 WHERE m.company_id = ${Number(c.id)}::bigint AND m.role = 'cofounder'
    ) t GROUP BY xuid, name ORDER BY min(rank), name LIMIT 200`;
  return rows.map((r) => ({ xuid: r.xuid, name: r.name, role: ["founder", "cofounder", "employee"][Number(r.rank)] }));
}
async function memberOrThrow(sql, c, xuid, what = "That person") {
  if (!xuid) return null;
  const p = await permsOf(sql, c, String(xuid));
  if (!capsOf(p).team) throw new HttpError(400, `${what} isn't on this company's team.`);
  const [pl] = await sql`SELECT gamertag FROM players WHERE xuid = ${String(xuid)}::text`;
  return { xuid: String(xuid), name: pl?.gamertag || "" };
}

// ---------- text checks ----------
async function mkFilter(sql) {
  const compiled = compileWordList(await sql`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`);
  const base = (v) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, "");
  return {
    // normal people-facing text: the same safety checks as the community (no phone numbers, addresses, bad words)
    strict(v, max, label, { optional = false } = {}) {
      const t = base(v).trim();
      if (!t) { if (optional) return ""; throw new HttpError(400, `${label}: write something.`); }
      const r = checkMessage(t, compiled, { maxLength: Math.max(max, 501) });
      if (!r.ok) throw new HttpError(400, `${label}: ${r.message || "that isn't allowed."}`);
      if (r.text.length > max) throw new HttpError(400, `${label}: at most ${max} characters.`);
      return r.text;
    },
    // short names and tags, and long notes: language filter and length only
    light(v, max, label, { optional = false, multiline = false } = {}) {
      let t = base(v);
      if (!multiline) t = t.replace(/\s+/g, " ");
      t = t.trim();
      if (!t) { if (optional) return ""; throw new HttpError(400, `${label}: write something.`); }
      if (t.length > max) throw new HttpError(400, `${label}: at most ${max.toLocaleString("en-US")} characters.`);
      if (findProfanity(t, compiled)) throw new HttpError(400, `${label}: that contains language that isn't allowed here.`);
      return t;
    },
  };
}
function day(v, label, { optional = true, pastYears = 3, futureYears = 5 } = {}) {
  if (v === null || v === undefined || v === "") { if (optional) return null; throw new HttpError(400, `${label}: pick a date.`); }
  const s = String(v);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new HttpError(400, `${label}: pick a date.`);
  const y = new Date().getUTCFullYear();
  if (d.getUTCFullYear() < y - pastYears || d.getUTCFullYear() > y + futureYears) throw new HttpError(400, `${label}: that date is too far away.`);
  return s;
}
const pick = (v, list, label) => { if (!list.includes(v)) throw new HttpError(400, `${label}: choose one of ${list.join(", ")}.`); return v; };
const todayIso = () => new Date().toISOString().slice(0, 10);
const iso = (v) => (v ? new Date(v).toISOString() : null);
const dayText = (v) => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : null);
const posInt = (v, label) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, `${label}: that isn't a valid reference.`); return n; };
const cents = (v, label, { allowZero = false } = {}) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < (allowZero ? 0 : 1) || n > LIMITS.maxCents) throw new HttpError(400, `${label}: enter an amount between $${allowZero ? "0" : "0.01"} and $100,000,000.`);
  return n;
};
const money = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const like = (q) => String(q || "").replace(/[\\%_]/g, (m) => `\\${m}`).slice(0, 40) + "%";

// ---------- activity trail ----------
async function tlog(sql, id, kind, refId, who, action, detail = "", vis = "team") {
  await sql`INSERT INTO biz_tool_log (company_id, kind, ref_id, actor_xuid, actor_name, action, detail, vis) VALUES (${id}::bigint, ${kind}::text, ${refId == null ? null : Number(refId)}::bigint, ${who?.xuid || ""}::text, ${who?.name || "System"}::text, ${action}::text, ${String(detail).slice(0, 200)}::text, ${vis}::text)`;
  await sql`DELETE FROM biz_tool_log WHERE company_id = ${id}::bigint AND id < (SELECT id FROM biz_tool_log WHERE company_id = ${id}::bigint ORDER BY id DESC OFFSET ${LIMITS.log}::int LIMIT 1)`;
}
const link = (id, tab = "tools") => `/biz/#/m/${id}/${tab}`;

// =====================================================================================================================
// Overview
// =====================================================================================================================
const meOf = (g) => ({ xuid: g.who.xuid, name: g.who.name, role: g.role, jobRole: g.jobRole });
export const bootstrap = R(null, false, async (g) => {
  const members = await teamMembers(g.sql, g.c);
  return json({ ok: true, me: meOf(g), caps: g.caps, members, limits: LIMITS, categories: { expense: EXPENSE_CATEGORIES, income: INCOME_CATEGORIES }, metrics: METRICS, stages: STAGES });
});

export const summary = R(null, false, async (g) => {
  const { sql, id, who, caps } = g;
  const [t] = await sql`SELECT count(*) FILTER (WHERE status <> 'done')::int AS open, count(*) FILTER (WHERE status <> 'done' AND assignee_xuid = ${who.xuid}::text)::int AS mine,
                               count(*) FILTER (WHERE status <> 'done' AND assignee_xuid = ${who.xuid}::text AND due < current_date)::int AS overdue,
                               count(*) FILTER (WHERE status = 'review')::int AS review
                          FROM biz_tasks WHERE company_id = ${id}::bigint`;
  const evs = await upcoming(sql, id, 3);
  const goals = await sql`SELECT g.id, g.title, k.start_value, k.target, k.value_now FROM biz_goals g LEFT JOIN biz_key_results k ON k.goal_id = g.id WHERE g.company_id = ${id}::bigint AND g.status = 'active' ORDER BY g.id`;
  const byGoal = new Map();
  for (const r of goals) { const x = byGoal.get(Number(r.id)) || { title: r.title, pcts: [] }; if (r.target != null) x.pcts.push(krPct(r)); byGoal.set(Number(r.id), x); }
  const goalList = [...byGoal.entries()].map(([gid, x]) => ({ id: gid, title: x.title, pct: x.pcts.length ? x.pcts.reduce((a, b) => a + b, 0) / x.pcts.length : 0 })).slice(0, 3);
  const [ann] = await sql`SELECT count(*)::int AS n FROM biz_announcements a WHERE a.company_id = ${id}::bigint AND NOT EXISTS (SELECT 1 FROM biz_announcement_reads r WHERE r.announcement_id = a.id AND r.xuid = ${who.xuid}::text)`;
  const [ack] = await sql`SELECT count(*)::int AS n FROM biz_announcements a WHERE a.company_id = ${id}::bigint AND a.need_ack AND NOT EXISTS (SELECT 1 FROM biz_announcement_reads r WHERE r.announcement_id = a.id AND r.xuid = ${who.xuid}::text AND r.acked_at IS NOT NULL)`;
  const out = { ok: true, caps, tasks: { open: t.open, mine: t.mine, overdue: t.overdue, review: t.review }, nextEvents: evs, goals: goalList, announcements: { unread: ann.n, needAck: ack.n } };
  if (caps.crm) { const [f] = await sql`SELECT count(*)::int AS n FROM biz_contacts WHERE company_id = ${id}::bigint AND next_follow_up <= current_date AND stage NOT IN ('won', 'lost')`; out.followUps = f.n; }
  if (caps.finance) {
    const month = todayIso().slice(0, 7);
    const sp = await spendByCategory(sql, id, month);
    const bud = await sql`SELECT category, limit_cents FROM biz_budgets WHERE company_id = ${id}::bigint`;
    out.budgetWarnings = bud.filter((b) => (sp.get(b.category) || 0) >= Number(b.limit_cents) * 0.8).length;
  }
  return json(out);
});

// =====================================================================================================================
// 1. Tasks (Kanban)
// =====================================================================================================================
const taskShape = (t) => ({
  id: Number(t.id), title: t.title, body: t.body, status: t.status, pos: Number(t.pos), priority: t.priority,
  assignee: t.assignee_xuid ? { xuid: t.assignee_xuid, name: t.assignee_name } : null, due: dayText(t.due),
  overdue: Boolean(t.due && t.status !== "done" && dayText(t.due) < todayIso()),
  labels: t.labels || [], checklist: t.checklist || [], createdBy: t.created_by_name, createdByXuid: t.created_by,
  createdAt: t.created_at, updatedAt: t.updated_at, doneAt: t.done_at || null, comments: Number(t.comments ?? 0),
});
const canEditTask = (g, t) => g.caps.lead || t.created_by === g.who.xuid || t.assignee_xuid === g.who.xuid;
async function loadTask(g, tid) {
  const [t] = await g.sql`SELECT t.*, (SELECT count(*)::int FROM biz_task_comments c WHERE c.task_id = t.id) AS comments FROM biz_tasks t WHERE t.id = ${posInt(tid, "Task")}::bigint AND t.company_id = ${g.id}::bigint`;
  if (!t) throw new HttpError(404, "That task isn't here any more.");
  return t;
}
const cleanList = (f, v, max, perItem, label) => {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new HttpError(400, `${label}: send a list.`);
  if (v.length > max) throw new HttpError(400, `${label}: at most ${max}.`);
  return v.map((x) => f(x, perItem, label));
};
function readLabels(F, v) {
  const out = [];
  for (const raw of cleanList((x, m, l) => F.light(x, m, l), v, LIMITS.labels, 20, "Label")) if (!out.some((o) => o.toLowerCase() === raw.toLowerCase())) out.push(raw);
  return out;
}
function readChecklist(F, v) {
  return cleanList((x, m, l) => {
    const o = x && typeof x === "object" ? x : { t: x, d: false };
    return { t: F.light(o.t, m, l), d: Boolean(o.d) };
  }, v, LIMITS.checklist, 120, "Checklist item");
}
async function assigneeFor(g, xuid) {
  if (!xuid) return { xuid: null, name: "" };
  if (!g.caps.lead && xuid !== g.who.xuid) throw new HttpError(403, "You can give tasks to yourself. Managers and Founders can give them to anyone.");
  const m = await memberOrThrow(g.sql, g.c, xuid, "That person");
  return m;
}
async function openCount(sql, id) { const [r] = await sql`SELECT count(*)::int AS n FROM biz_tasks WHERE company_id = ${id}::bigint AND status <> 'done'`; return r.n; }
async function nextPos(sql, id, status) { const [r] = await sql`SELECT COALESCE(max(pos), 0)::bigint AS p FROM biz_tasks WHERE company_id = ${id}::bigint AND status = ${status}::text`; return Number(r.p) + 1024; }

export const tasksList = R(null, false, async (g) => {
  const rows = await g.sql`
    SELECT * FROM (
      SELECT t.*, (SELECT count(*)::int FROM biz_task_comments c WHERE c.task_id = t.id) AS comments FROM biz_tasks t WHERE t.company_id = ${g.id}::bigint AND t.status <> 'done' ORDER BY t.status, t.pos, t.id LIMIT ${LIMITS.openTasks + 20}::int
    ) o
    UNION ALL
    SELECT * FROM (
      SELECT t.*, (SELECT count(*)::int FROM biz_task_comments c WHERE c.task_id = t.id) AS comments FROM biz_tasks t WHERE t.company_id = ${g.id}::bigint AND t.status = 'done' ORDER BY t.pos, t.id LIMIT 100
    ) d`;
  return json({ ok: true, tasks: rows.map(taskShape), openCap: LIMITS.openTasks });
});

export const taskCreate = R(null, true, async (g) => {
  const b = await body(g), F = await mkFilter(g.sql);
  const title = F.strict(b.title, 120, "Title");
  const desc = F.strict(b.body, 2000, "Description", { optional: true });
  const status = pick(b.status || "todo", ["todo", "doing", "review"], "Column");
  const priority = pick(b.priority || "normal", PRIORITIES, "Priority");
  const due = day(b.due, "Due date", { pastYears: 10, futureYears: 5 });
  const labels = readLabels(F, b.labels), checklist = readChecklist(F, b.checklist);
  const a = await assigneeFor(g, b.assignee || null);
  const pos = await nextPos(g.sql, g.id, status);
  const [t] = await g.sql`
    INSERT INTO biz_tasks (company_id, title, body, status, pos, assignee_xuid, assignee_name, due, priority, labels, checklist, created_by, created_by_name)
    SELECT ${g.id}::bigint, ${title}::text, ${desc}::text, ${status}::text, ${pos}::bigint, ${a.xuid}::text, ${a.name}::text, ${due}::date, ${priority}::text, ${JSON.stringify(labels)}::jsonb, ${JSON.stringify(checklist)}::jsonb, ${g.who.xuid}::text, ${g.who.name}::text
     WHERE (SELECT count(*) FROM biz_tasks WHERE company_id = ${g.id}::bigint AND status <> 'done') < ${LIMITS.openTasks}::int
    RETURNING id`;
  if (!t) throw new HttpError(409, `You have ${LIMITS.openTasks} open tasks. Finish or delete some first.`);
  if (await openCount(g.sql, g.id) > LIMITS.openTasks) {   // two people added one at the same moment
    await g.sql`DELETE FROM biz_tasks WHERE id = ${Number(t.id)}::bigint`;
    throw new HttpError(409, `You have ${LIMITS.openTasks} open tasks. Finish or delete some first.`);
  }
  await tlog(g.sql, g.id, "task", t.id, g.who, "created", title);
  if (a.xuid && a.xuid !== g.who.xuid) await tell(g.env, g.sql, [a.xuid], "New task for you", `${g.who.name} gave you a task: ${title}${due ? ` (due ${due})` : ""}`, `bztask-${t.id}`, link(g.id));
  return json({ ok: true, id: Number(t.id), message: "Task added." });
});

export const taskGet = R(null, false, async (g) => {
  const t = await loadTask(g, g.params.tid);
  const comments = await g.sql`SELECT id, xuid, name, body, created_at FROM biz_task_comments WHERE task_id = ${Number(t.id)}::bigint ORDER BY id LIMIT ${LIMITS.commentsPerTask}::int`;
  const trail = await g.sql`SELECT actor_name, action, detail, created_at FROM biz_tool_log WHERE company_id = ${g.id}::bigint AND kind = 'task' AND ref_id = ${Number(t.id)}::bigint ORDER BY id DESC LIMIT 30`;
  return json({ ok: true, task: taskShape(t), canEdit: canEditTask(g, t), canDelete: g.caps.lead || t.created_by === g.who.xuid,
    comments: comments.map((c) => ({ id: Number(c.id), name: c.name, body: c.body, at: c.created_at, mine: c.xuid === g.who.xuid, canDelete: c.xuid === g.who.xuid || g.caps.lead })),
    trail: trail.map((x) => ({ who: x.actor_name, action: x.action, detail: x.detail, at: x.created_at })) });
});

export const taskUpdate = R(null, true, async (g) => {
  const t = await loadTask(g, g.params.tid);
  if (!canEditTask(g, t)) throw new HttpError(403, "You can change tasks you made, tasks given to you, or any task if you're a Manager or Founder.");
  const b = await body(g), F = await mkFilter(g.sql);
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  const title = has("title") ? F.strict(b.title, 120, "Title") : t.title;
  const desc = has("body") ? F.strict(b.body, 2000, "Description", { optional: true }) : t.body;
  const priority = has("priority") ? pick(b.priority, PRIORITIES, "Priority") : t.priority;
  const due = has("due") ? day(b.due, "Due date", { pastYears: 10, futureYears: 5 }) : dayText(t.due);
  const labels = has("labels") ? readLabels(F, b.labels) : t.labels;
  const checklist = has("checklist") ? readChecklist(F, b.checklist) : t.checklist;
  let ax = t.assignee_xuid, an = t.assignee_name, reassigned = false;
  if (has("assignee") && (b.assignee || null) !== (t.assignee_xuid || null)) { const a = await assigneeFor(g, b.assignee || null); ax = a.xuid; an = a.name; reassigned = true; }
  const dueChanged = due !== dayText(t.due);
  await g.sql`UPDATE biz_tasks SET title = ${title}::text, body = ${desc}::text, priority = ${priority}::text, due = ${due}::date, labels = ${JSON.stringify(labels)}::jsonb, checklist = ${JSON.stringify(checklist)}::jsonb,
                     assignee_xuid = ${ax}::text, assignee_name = ${an || ""}::text, updated_at = now(),
                     due_notified_at = CASE WHEN ${reassigned || dueChanged}::boolean THEN NULL ELSE due_notified_at END
               WHERE id = ${Number(t.id)}::bigint AND company_id = ${g.id}::bigint`;
  const bits = [];
  if (title !== t.title) bits.push("title");
  if (desc !== t.body) bits.push("description");
  if (priority !== t.priority) bits.push(`priority to ${priority}`);
  if (dueChanged) bits.push(due ? `due date to ${due}` : "removed the due date");
  if (JSON.stringify(checklist) !== JSON.stringify(t.checklist)) bits.push("checklist");
  if (JSON.stringify(labels) !== JSON.stringify(t.labels)) bits.push("labels");
  if (reassigned) bits.push(ax ? `assigned to ${an}` : "unassigned");
  if (bits.length) await tlog(g.sql, g.id, "task", t.id, g.who, "changed", bits.join(", "));
  if (reassigned && ax && ax !== g.who.xuid) await tell(g.env, g.sql, [ax], "New task for you", `${g.who.name} gave you a task: ${title}${due ? ` (due ${due})` : ""}`, `bztask-${t.id}`, link(g.id));
  return json({ ok: true, message: "Saved." });
});

// POST .../tasks/:tid/move { status, beforeId }: puts the card in a column, in front of another card (or at the end). The order is saved.
export async function placeTask(sql, id, taskId, status, beforeId) {
  const col = await sql`SELECT id, pos FROM biz_tasks WHERE company_id = ${id}::bigint AND status = ${status}::text AND id <> ${taskId}::bigint ORDER BY pos, id`;
  let idx = beforeId ? col.findIndex((x) => Number(x.id) === Number(beforeId)) : -1;
  if (idx < 0) idx = col.length;
  const prev = idx > 0 ? Number(col[idx - 1].pos) : null, next = idx < col.length ? Number(col[idx].pos) : null;
  if (prev !== null && next !== null && next - prev < 2) {   // no room between the two: number the column again, then retry
    await sql`UPDATE biz_tasks t SET pos = r.n * 1024 FROM (SELECT id, row_number() OVER (ORDER BY pos, id) AS n FROM biz_tasks WHERE company_id = ${id}::bigint AND status = ${status}::text) r WHERE t.id = r.id AND t.id <> ${taskId}::bigint`;
    return placeTask(sql, id, taskId, status, beforeId);
  }
  return prev === null && next === null ? 1024 : next === null ? prev + 1024 : prev === null ? next - 1024 : Math.floor((prev + next) / 2);
}
export const taskMove = R(null, true, async (g) => {
  const t = await loadTask(g, g.params.tid);
  if (!canEditTask(g, t)) throw new HttpError(403, "You can move tasks you made, tasks given to you, or any task if you're a Manager or Founder.");
  const b = await body(g);
  const status = pick(b.status, STATUSES, "Column");
  if (t.status === "done" && status !== "done" && (await openCount(g.sql, g.id)) >= LIMITS.openTasks) throw new HttpError(409, `You have ${LIMITS.openTasks} open tasks. Finish or delete some first.`);
  const pos = await placeTask(g.sql, g.id, Number(t.id), status, b.beforeId ? posInt(b.beforeId, "Card") : null);
  await g.sql`UPDATE biz_tasks SET status = ${status}::text, pos = ${pos}::bigint, updated_at = now(), done_at = CASE WHEN ${status === "done"}::boolean THEN COALESCE(done_at, now()) ELSE NULL END WHERE id = ${Number(t.id)}::bigint AND company_id = ${g.id}::bigint`;
  if (status !== t.status) {
    await tlog(g.sql, g.id, "task", t.id, g.who, status === "done" ? "completed" : "moved", status === "done" ? t.title : `${t.title}: ${t.status} to ${status}`);
    if (status === "done") await g.sql`DELETE FROM biz_tasks WHERE company_id = ${g.id}::bigint AND status = 'done' AND id IN (SELECT id FROM biz_tasks WHERE company_id = ${g.id}::bigint AND status = 'done' ORDER BY done_at DESC NULLS LAST, id DESC OFFSET ${LIMITS.doneKept}::int)`;
  }
  return json({ ok: true, pos });
});

export const taskDelete = R(null, true, async (g) => {
  const t = await loadTask(g, g.params.tid);
  if (!(g.caps.lead || t.created_by === g.who.xuid)) throw new HttpError(403, "Only the person who made a task, or a Manager or Founder, can delete it.");
  await g.sql`DELETE FROM biz_tasks WHERE id = ${Number(t.id)}::bigint AND company_id = ${g.id}::bigint`;
  await tlog(g.sql, g.id, "task", t.id, g.who, "deleted", t.title);
  return json({ ok: true, message: "Task deleted." });
});

export const taskComment = R(null, true, async (g) => {
  const t = await loadTask(g, g.params.tid);
  const F = await mkFilter(g.sql);
  const text = F.strict((await body(g)).body, 600, "Comment");
  const [r] = await g.sql`INSERT INTO biz_task_comments (task_id, company_id, xuid, name, body) SELECT ${Number(t.id)}::bigint, ${g.id}::bigint, ${g.who.xuid}::text, ${g.who.name}::text, ${text}::text
                           WHERE (SELECT count(*) FROM biz_task_comments WHERE task_id = ${Number(t.id)}::bigint) < ${LIMITS.commentsPerTask}::int RETURNING id`;
  if (!r) throw new HttpError(409, "This task has a lot of comments already.");
  await tlog(g.sql, g.id, "task", t.id, g.who, "commented", t.title);
  return json({ ok: true, id: Number(r.id) });
});
export const taskCommentDelete = R(null, true, async (g) => {
  const cid = posInt(g.params.cid, "Comment");
  const [c] = await g.sql`SELECT xuid FROM biz_task_comments WHERE id = ${cid}::bigint AND task_id = ${posInt(g.params.tid, "Task")}::bigint AND company_id = ${g.id}::bigint`;
  if (!c) throw new HttpError(404, "That comment isn't here any more.");
  if (c.xuid !== g.who.xuid && !g.caps.lead) throw new HttpError(403, "You can delete your own comments. Managers and Founders can delete any.");
  await g.sql`DELETE FROM biz_task_comments WHERE id = ${cid}::bigint`;
  return json({ ok: true });
});

// =====================================================================================================================
// 2. Goals (OKRs)
// =====================================================================================================================
export function krPct(k) {
  const s = Number(k.start_value ?? 0), t = Number(k.target), v = Number(k.value_now ?? 0);
  if (t === s) return v >= t ? 1 : 0;
  return Math.max(0, Math.min(1, (v - s) / (t - s)));
}
async function hasTable(sql, name) { const [r] = await sql`SELECT to_regclass(${"public." + name}::text) IS NOT NULL AS ok`; return Boolean(r.ok); }

// Built-in numbers a key result can follow. Each one reads tables that already exist (and returns null if one is missing).
export async function metricValue(sql, companyId, metric) {
  const id = Number(companyId);
  if (metric === "share_price") {
    if (!(await hasTable(sql, "companies"))) return null;
    const [c] = await sql`SELECT reserve_cents, pool_shares FROM companies WHERE id = ${id}::bigint`;
    return c ? Math.round(spot(Number(c.reserve_cents), Number(c.pool_shares))) / 100 : null;
  }
  if (metric === "followers") {
    if (!(await hasTable(sql, "stock_watch"))) return null;
    const [r] = await sql`SELECT count(*)::int AS n FROM stock_watch WHERE company_id = ${id}::bigint`; return r.n;
  }
  if (metric === "holders") {
    if (!(await hasTable(sql, "stock_holdings"))) return null;
    const [r] = await sql`SELECT count(DISTINCT xuid)::int AS n FROM stock_holdings WHERE company_id = ${id}::bigint AND shares > 0`; return r.n;
  }
  if (metric === "rating") {
    if (!(await hasTable(sql, "company_reviews"))) return null;
    const [r] = await sql`SELECT avg(stars)::float AS a FROM company_reviews WHERE company_id = ${id}::bigint`;
    return r.a == null ? 0 : Math.round(Number(r.a) * 10) / 10;
  }
  if (metric === "revenue_30d") {
    if (!(await hasTable(sql, "company_invoices"))) return null;
    const [r] = await sql`SELECT COALESCE(sum(amount_cents - fee_cents), 0)::bigint AS c FROM company_invoices WHERE from_id = ${id}::bigint AND status = 'paid' AND settled_at > now() - interval '30 days'`;
    return Number(r.c) / 100;
  }
  return null;
}
async function loadGoals(sql, id, who, caps) {
  const goals = await sql`SELECT * FROM biz_goals WHERE company_id = ${id}::bigint ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'done' THEN 1 ELSE 2 END, id DESC LIMIT ${LIMITS.goals}::int`;
  const krs = goals.length ? await sql`SELECT * FROM biz_key_results WHERE company_id = ${id}::bigint ORDER BY goal_id, pos, id` : [];
  const by = new Map();
  for (const k of krs) { const l = by.get(Number(k.goal_id)) || []; l.push(k); by.set(Number(k.goal_id), l); }
  return goals.map((gl) => {
    const ks = (by.get(Number(gl.id)) || []).map((k) => ({ id: Number(k.id), title: k.title, start: Number(k.start_value), target: Number(k.target), value: Number(k.value_now), unit: k.unit, metric: k.metric, pct: krPct(k), updatedAt: k.updated_at }));
    return { id: Number(gl.id), title: gl.title, body: gl.body, owner: gl.owner_xuid ? { xuid: gl.owner_xuid, name: gl.owner_name } : null, quarter: gl.quarter, due: dayText(gl.due), status: gl.status,
      overdue: Boolean(gl.due && gl.status === "active" && dayText(gl.due) < todayIso()), keyResults: ks, pct: ks.length ? ks.reduce((a, k) => a + k.pct, 0) / ks.length : 0,
      canEdit: caps.lead, canUpdate: caps.lead || gl.owner_xuid === who.xuid };
  });
}
export const goalsList = R(null, false, async (g) => json({ ok: true, goals: await loadGoals(g.sql, g.id, g.who, g.caps), metrics: METRICS, limits: { goals: LIMITS.goals, keyResults: LIMITS.keyResults } }));

function quarterOf(v) {
  const s = String(v || "").trim().toUpperCase();
  if (!s) return "";
  const m = /^(\d{4})-?Q([1-4])$/.exec(s);
  if (!m) throw new HttpError(400, "Quarter: use a format like 2026-Q3.");
  return `${m[1]}-Q${m[2]}`;
}
function numberIn(v, label, { min = -1e12, max = 1e12 } = {}) {
  const n = Number(v);
  if (v === "" || v === null || v === undefined || !Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${label}: enter a number.`);
  return Math.round(n * 100) / 100;
}
async function loadGoal(g, gid) {
  const [x] = await g.sql`SELECT * FROM biz_goals WHERE id = ${posInt(gid, "Goal")}::bigint AND company_id = ${g.id}::bigint`;
  if (!x) throw new HttpError(404, "That goal isn't here any more.");
  return x;
}
async function readKr(g, F, b, goalId) {
  const title = F.light(b.title, 100, "Key result");
  const metric = b.metric ? pick(b.metric, Object.keys(METRICS), "Tracks") : null;
  const target = numberIn(b.target, "Target");
  const unit = F.light(b.unit ?? (metric ? METRICS[metric].unit : ""), 12, "Unit", { optional: true });
  let start = b.start == null || b.start === "" ? 0 : numberIn(b.start, "Starting value");
  let value = 0;
  if (metric) { value = (await metricValue(g.sql, g.id, metric)) ?? 0; if (b.start == null || b.start === "") start = value; }
  else value = b.value == null || b.value === "" ? start : numberIn(b.value, "Current value");
  return { title, metric, target, unit, start, value };
}
export const goalCreate = R("lead", true, async (g) => {
  const b = await body(g), F = await mkFilter(g.sql);
  const title = F.strict(b.title, 120, "Goal");
  const desc = F.strict(b.body, 600, "Details", { optional: true });
  const quarter = quarterOf(b.quarter), due = day(b.due, "Due date", { pastYears: 10, futureYears: 5 });
  const owner = b.owner ? await memberOrThrow(g.sql, g.c, b.owner, "The owner") : { xuid: null, name: "" };
  const krs = Array.isArray(b.keyResults) ? b.keyResults : [];
  if (krs.length > LIMITS.keyResults) throw new HttpError(400, `A goal can have up to ${LIMITS.keyResults} key results.`);
  const read = []; for (const k of krs) read.push(await readKr(g, F, k));
  const [row] = await g.sql`INSERT INTO biz_goals (company_id, title, body, owner_xuid, owner_name, quarter, due, created_by, created_by_name)
                             SELECT ${g.id}::bigint, ${title}::text, ${desc}::text, ${owner.xuid}::text, ${owner.name}::text, ${quarter}::text, ${due}::date, ${g.who.xuid}::text, ${g.who.name}::text
                              WHERE (SELECT count(*) FROM biz_goals WHERE company_id = ${g.id}::bigint) < ${LIMITS.goals}::int RETURNING id`;
  if (!row) throw new HttpError(409, `A company can have ${LIMITS.goals} goals. Delete an old one first.`);
  let pos = 0;
  for (const k of read) await g.sql`INSERT INTO biz_key_results (goal_id, company_id, title, start_value, target, value_now, unit, metric, pos) VALUES (${Number(row.id)}::bigint, ${g.id}::bigint, ${k.title}::text, ${k.start}::numeric, ${k.target}::numeric, ${k.value}::numeric, ${k.unit}::text, ${k.metric}::text, ${pos++}::int)`;
  await tlog(g.sql, g.id, "goal", row.id, g.who, "created", title);
  if (owner.xuid && owner.xuid !== g.who.xuid) await tell(g.env, g.sql, [owner.xuid], "You own a new goal", `${g.who.name} made you the owner of "${title}".`, `bzgoal-${row.id}`, link(g.id));
  return json({ ok: true, id: Number(row.id), message: "Goal added." });
});
export const goalUpdate = R("lead", true, async (g) => {
  const x = await loadGoal(g, g.params.gid);
  const b = await body(g), F = await mkFilter(g.sql);
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  const title = has("title") ? F.strict(b.title, 120, "Goal") : x.title;
  const desc = has("body") ? F.strict(b.body, 600, "Details", { optional: true }) : x.body;
  const quarter = has("quarter") ? quarterOf(b.quarter) : x.quarter;
  const due = has("due") ? day(b.due, "Due date", { pastYears: 10, futureYears: 5 }) : dayText(x.due);
  const status = has("status") ? pick(b.status, ["active", "done", "archived"], "Status") : x.status;
  if (status === "active" && x.status !== "active") {
    const [n] = await g.sql`SELECT count(*)::int AS n FROM biz_goals WHERE company_id = ${g.id}::bigint AND status = 'active'`;
    if (n.n >= LIMITS.activeGoals) throw new HttpError(409, `Up to ${LIMITS.activeGoals} goals can be active at once.`);
  }
  const owner = has("owner") ? (b.owner ? await memberOrThrow(g.sql, g.c, b.owner, "The owner") : { xuid: null, name: "" }) : { xuid: x.owner_xuid, name: x.owner_name };
  await g.sql`UPDATE biz_goals SET title = ${title}::text, body = ${desc}::text, quarter = ${quarter}::text, due = ${due}::date, status = ${status}::text, owner_xuid = ${owner.xuid}::text, owner_name = ${owner.name || ""}::text, updated_at = now() WHERE id = ${Number(x.id)}::bigint AND company_id = ${g.id}::bigint`;
  await tlog(g.sql, g.id, "goal", x.id, g.who, status !== x.status ? status : "changed", title);
  return json({ ok: true, message: "Saved." });
});
export const goalDelete = R("lead", true, async (g) => {
  const x = await loadGoal(g, g.params.gid);
  await g.sql`DELETE FROM biz_goals WHERE id = ${Number(x.id)}::bigint AND company_id = ${g.id}::bigint`;
  await tlog(g.sql, g.id, "goal", x.id, g.who, "deleted", x.title);
  return json({ ok: true, message: "Goal deleted." });
});
export const krAdd = R("lead", true, async (g) => {
  const x = await loadGoal(g, g.params.gid);
  const F = await mkFilter(g.sql), k = await readKr(g, F, await body(g));
  const [r] = await g.sql`INSERT INTO biz_key_results (goal_id, company_id, title, start_value, target, value_now, unit, metric, pos)
                           SELECT ${Number(x.id)}::bigint, ${g.id}::bigint, ${k.title}::text, ${k.start}::numeric, ${k.target}::numeric, ${k.value}::numeric, ${k.unit}::text, ${k.metric}::text, COALESCE((SELECT max(pos) + 1 FROM biz_key_results WHERE goal_id = ${Number(x.id)}::bigint), 0)
                            WHERE (SELECT count(*) FROM biz_key_results WHERE goal_id = ${Number(x.id)}::bigint) < ${LIMITS.keyResults}::int RETURNING id`;
  if (!r) throw new HttpError(409, `A goal can have up to ${LIMITS.keyResults} key results.`);
  await tlog(g.sql, g.id, "goal", x.id, g.who, "added a key result", k.title);
  return json({ ok: true, id: Number(r.id) });
});
async function loadKr(g) {
  const [k] = await g.sql`SELECT * FROM biz_key_results WHERE id = ${posInt(g.params.kid, "Key result")}::bigint AND goal_id = ${posInt(g.params.gid, "Goal")}::bigint AND company_id = ${g.id}::bigint`;
  if (!k) throw new HttpError(404, "That key result isn't here any more.");
  return k;
}
export const krUpdate = R("lead", true, async (g) => {
  const k = await loadKr(g), F = await mkFilter(g.sql);
  const n = await readKr(g, F, { title: k.title, target: k.target, unit: k.unit, start: k.start_value, value: k.value_now, metric: k.metric, ...(await body(g)) });
  await g.sql`UPDATE biz_key_results SET title = ${n.title}::text, start_value = ${n.start}::numeric, target = ${n.target}::numeric, value_now = ${n.value}::numeric, unit = ${n.unit}::text, metric = ${n.metric}::text, updated_at = now() WHERE id = ${Number(k.id)}::bigint`;
  return json({ ok: true });
});
export const krDelete = R("lead", true, async (g) => {
  const k = await loadKr(g);
  await g.sql`DELETE FROM biz_key_results WHERE id = ${Number(k.id)}::bigint`;
  return json({ ok: true });
});
// The goal's owner (or a lead) updates the number of a key result that isn't tracked automatically.
export const krProgress = R(null, true, async (g) => {
  const x = await loadGoal(g, g.params.gid), k = await loadKr(g);
  if (!(g.caps.lead || x.owner_xuid === g.who.xuid)) throw new HttpError(403, "Only the goal's owner, or a Manager or Founder, can update its numbers.");
  if (k.metric) throw new HttpError(409, "This key result follows a built-in number and updates by itself.");
  const v = numberIn((await body(g)).value, "Current value");
  await g.sql`UPDATE biz_key_results SET value_now = ${v}::numeric, updated_at = now() WHERE id = ${Number(k.id)}::bigint AND metric IS NULL`;
  await tlog(g.sql, g.id, "goal", x.id, g.who, "updated progress", `${k.title}: ${v}${k.unit ? " " + k.unit : ""}`);
  return json({ ok: true });
});

// The cron job: refresh every key result that follows a built-in number.
export async function refreshMetrics(sql) {
  const rows = await sql`SELECT k.id, k.company_id, k.metric, k.value_now FROM biz_key_results k JOIN biz_goals gl ON gl.id = k.goal_id AND gl.status = 'active' JOIN companies c ON c.id = k.company_id AND c.status = 'active'
                          WHERE k.metric IS NOT NULL ORDER BY k.id LIMIT 600`;
  const cache = new Map(); let changed = 0;
  for (const k of rows) {
    const key = `${k.company_id}:${k.metric}`;
    if (!cache.has(key)) cache.set(key, await metricValue(sql, k.company_id, k.metric).catch(() => null));
    const v = cache.get(key);
    if (v == null || Number(k.value_now) === v) continue;
    const r = await sql`UPDATE biz_key_results SET value_now = ${v}::numeric, updated_at = now() WHERE id = ${Number(k.id)}::bigint AND value_now IS DISTINCT FROM ${v}::numeric RETURNING id`;
    changed += r.length;
  }
  return changed;
}

// =====================================================================================================================
// 3. Notes and documents
// =====================================================================================================================
const noteShape = (n, g, full = false) => ({
  id: Number(n.id), title: n.title, folderId: n.folder_id ? Number(n.folder_id) : null, pinned: n.pinned, share: n.share, author: n.author_name, authorXuid: n.author_xuid, updatedBy: n.updated_by_name,
  createdAt: n.created_at, updatedAt: n.updated_at, mine: n.author_xuid === g.who.xuid, canEdit: n.author_xuid === g.who.xuid || (g.caps.lead && n.share !== "private"),
  ...(full ? { body: n.body } : { snippet: String(n.body).replace(/[#*_\[\]()>`-]/g, "").replace(/\s+/g, " ").trim().slice(0, 140) }),
});
async function loadNote(g, nid) {
  const [n] = await g.sql`SELECT * FROM biz_notes n WHERE n.id = ${posInt(nid, "Note")}::bigint AND n.company_id = ${g.id}::bigint
                           AND (n.share = 'everyone' OR n.author_xuid = ${g.who.xuid}::text OR (n.share = 'managers' AND ${g.caps.lead}::boolean))`;
  if (!n) throw new HttpError(404, "That note isn't here, or it isn't shared with you.");
  return n;
}
export const notesList = R(null, false, async (g) => {
  const rows = await g.sql`SELECT * FROM biz_notes n WHERE n.company_id = ${g.id}::bigint AND (n.share = 'everyone' OR n.author_xuid = ${g.who.xuid}::text OR (n.share = 'managers' AND ${g.caps.lead}::boolean))
                            ORDER BY n.pinned DESC, n.updated_at DESC LIMIT ${LIMITS.notes}::int`;
  const folders = await g.sql`SELECT id, name FROM biz_note_folders WHERE company_id = ${g.id}::bigint ORDER BY name LIMIT ${LIMITS.folders}::int`;
  return json({ ok: true, notes: rows.map((n) => noteShape(n, g)), folders: folders.map((f) => ({ id: Number(f.id), name: f.name })), limits: { notes: LIMITS.notes, folders: LIMITS.folders, versions: LIMITS.versions, body: LIMITS.noteBody } });
});
export const noteGet = R(null, false, async (g) => {
  const n = await loadNote(g, g.params.nid);
  const versions = await g.sql`SELECT id, by_name, created_at, left(body, 80) AS preview FROM biz_note_versions WHERE note_id = ${Number(n.id)}::bigint ORDER BY id DESC LIMIT ${LIMITS.versions}::int`;
  return json({ ok: true, note: noteShape(n, g, true), versions: versions.map((v) => ({ id: Number(v.id), by: v.by_name, at: v.created_at, preview: v.preview })) });
});
async function folderOk(g, v) {
  if (v == null || v === "") return null;
  const [f] = await g.sql`SELECT id FROM biz_note_folders WHERE id = ${posInt(v, "Folder")}::bigint AND company_id = ${g.id}::bigint`;
  if (!f) throw new HttpError(404, "That folder isn't here any more.");
  return Number(f.id);
}
async function snapshot(sql, n, by) {
  await sql`INSERT INTO biz_note_versions (note_id, title, body, by_name) VALUES (${Number(n.id)}::bigint, ${n.title}::text, ${n.body}::text, ${by}::text)`;
  await sql`DELETE FROM biz_note_versions WHERE note_id = ${Number(n.id)}::bigint AND id NOT IN (SELECT id FROM biz_note_versions WHERE note_id = ${Number(n.id)}::bigint ORDER BY id DESC LIMIT ${LIMITS.versions}::int)`;
}
export const noteCreate = R(null, true, async (g) => {
  const b = await body(g, 80_000), F = await mkFilter(g.sql);
  const title = F.light(b.title, 100, "Title"), text = F.light(b.body, LIMITS.noteBody, "Note", { optional: true, multiline: true });
  const share = pick(b.share || "everyone", ["everyone", "managers", "private"], "Share with");
  if (share === "managers" && !g.caps.lead) throw new HttpError(403, "Only Managers and Founders can share a note with managers only.");
  const folder = await folderOk(g, b.folderId);
  const [n] = await g.sql`INSERT INTO biz_notes (company_id, folder_id, title, body, share, author_xuid, author_name, updated_by_name)
                           SELECT ${g.id}::bigint, ${folder}::bigint, ${title}::text, ${text}::text, ${share}::text, ${g.who.xuid}::text, ${g.who.name}::text, ${g.who.name}::text
                            WHERE (SELECT count(*) FROM biz_notes WHERE company_id = ${g.id}::bigint) < ${LIMITS.notes}::int RETURNING id`;
  if (!n) throw new HttpError(409, `A company can keep ${LIMITS.notes} notes. Delete an old one first.`);
  if (share !== "private") await tlog(g.sql, g.id, "note", n.id, g.who, "wrote a note", title, share === "managers" ? "lead" : "team");
  return json({ ok: true, id: Number(n.id), message: "Note saved." });
});
export const noteUpdate = R(null, true, async (g) => {
  const n = await loadNote(g, g.params.nid);
  const mine = n.author_xuid === g.who.xuid;
  if (!(mine || (g.caps.lead && n.share !== "private"))) throw new HttpError(403, "Only the author, or a Manager or Founder (for shared notes), can edit this note.");
  const b = await body(g, 80_000), F = await mkFilter(g.sql);
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  const title = has("title") ? F.light(b.title, 100, "Title") : n.title;
  const text = has("body") ? F.light(b.body, LIMITS.noteBody, "Note", { optional: true, multiline: true }) : n.body;
  const share = has("share") ? pick(b.share, ["everyone", "managers", "private"], "Share with") : n.share;
  if (share !== n.share) {
    if (share === "private" && !mine) throw new HttpError(403, "Only the author can make a note private.");
    if (share === "managers" && !g.caps.lead) throw new HttpError(403, "Only Managers and Founders can share a note with managers only.");
  }
  const folder = has("folderId") ? await folderOk(g, b.folderId) : (n.folder_id ? Number(n.folder_id) : null);
  const pinned = has("pinned") ? Boolean(b.pinned) : n.pinned;
  const contentChanged = title !== n.title || text !== n.body;
  if (contentChanged) await snapshot(g.sql, n, g.who.name);   // the old text stays in the history (last 10)
  await g.sql`UPDATE biz_notes SET title = ${title}::text, body = ${text}::text, share = ${share}::text, folder_id = ${folder}::bigint, pinned = ${pinned}::boolean,
                     updated_at = CASE WHEN ${contentChanged}::boolean THEN now() ELSE updated_at END, updated_by_name = CASE WHEN ${contentChanged}::boolean THEN ${g.who.name}::text ELSE updated_by_name END
               WHERE id = ${Number(n.id)}::bigint AND company_id = ${g.id}::bigint`;
  if (contentChanged && share !== "private") await tlog(g.sql, g.id, "note", n.id, g.who, "edited a note", title, share === "managers" ? "lead" : "team");
  return json({ ok: true, message: "Saved." });
});
export const noteDelete = R(null, true, async (g) => {
  const n = await loadNote(g, g.params.nid);
  if (!(n.author_xuid === g.who.xuid || (g.caps.lead && n.share !== "private"))) throw new HttpError(403, "Only the author, or a Manager or Founder (for shared notes), can delete this note.");
  await g.sql`DELETE FROM biz_notes WHERE id = ${Number(n.id)}::bigint AND company_id = ${g.id}::bigint`;
  if (n.share !== "private") await tlog(g.sql, g.id, "note", n.id, g.who, "deleted a note", n.title, n.share === "managers" ? "lead" : "team");
  return json({ ok: true, message: "Note deleted." });
});
export const noteRestore = R(null, true, async (g) => {
  const n = await loadNote(g, g.params.nid);
  if (!(n.author_xuid === g.who.xuid || (g.caps.lead && n.share !== "private"))) throw new HttpError(403, "Only the author, or a Manager or Founder, can restore an older version.");
  const [v] = await g.sql`SELECT title, body FROM biz_note_versions WHERE id = ${posInt((await body(g)).versionId, "Version")}::bigint AND note_id = ${Number(n.id)}::bigint`;
  if (!v) throw new HttpError(404, "That version isn't here any more.");
  await snapshot(g.sql, n, g.who.name);
  await g.sql`UPDATE biz_notes SET title = ${v.title}::text, body = ${v.body}::text, updated_at = now(), updated_by_name = ${g.who.name}::text WHERE id = ${Number(n.id)}::bigint`;
  return json({ ok: true, message: "Restored." });
});
export const folderCreate = R(null, true, async (g) => {
  const F = await mkFilter(g.sql), name = F.light((await body(g)).name, 40, "Folder name");
  const [f] = await g.sql`INSERT INTO biz_note_folders (company_id, name) SELECT ${g.id}::bigint, ${name}::text WHERE (SELECT count(*) FROM biz_note_folders WHERE company_id = ${g.id}::bigint) < ${LIMITS.folders}::int
                           AND NOT EXISTS (SELECT 1 FROM biz_note_folders WHERE company_id = ${g.id}::bigint AND lower(name) = lower(${name}::text)) RETURNING id`;
  if (!f) throw new HttpError(409, `A folder with that name exists, or you have ${LIMITS.folders} folders already.`);
  return json({ ok: true, id: Number(f.id) });
});
export const folderRename = R("lead", true, async (g) => {
  const F = await mkFilter(g.sql), name = F.light((await body(g)).name, 40, "Folder name");
  const r = await g.sql`UPDATE biz_note_folders SET name = ${name}::text WHERE id = ${posInt(g.params.fid, "Folder")}::bigint AND company_id = ${g.id}::bigint RETURNING id`;
  if (!r.length) throw new HttpError(404, "That folder isn't here any more.");
  return json({ ok: true });
});
export const folderDelete = R("lead", true, async (g) => {
  const r = await g.sql`DELETE FROM biz_note_folders WHERE id = ${posInt(g.params.fid, "Folder")}::bigint AND company_id = ${g.id}::bigint RETURNING id`;   // notes inside move to "No folder"
  if (!r.length) throw new HttpError(404, "That folder isn't here any more.");
  return json({ ok: true });
});

// =====================================================================================================================
// 4. Calendar
// =====================================================================================================================
const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
// The start times (ms) of an event that touch [fromMs, toMs). ev: { startsMs, endsMs, recur: none|weekly|monthly, untilDay: 'YYYY-MM-DD' | null }.
// Weekly = every 7 days from the start. Monthly = the same day of the month (the 31st falls on the last day of shorter months), always counted from the first start.
export function occurrences(ev, fromMs, toMs, cap = 400) {
  const s = ev.startsMs, dur = Math.max(0, (ev.endsMs ?? ev.startsMs) - ev.startsMs);
  const untilMs = ev.untilDay ? new Date(`${ev.untilDay}T00:00:00Z`).getTime() + DAY : Infinity;
  const out = [], hit = (t) => t < toMs && t + dur >= fromMs && t < untilMs;
  if (!ev.recur || ev.recur === "none") return hit(s) ? [s] : [];
  if (ev.recur === "weekly") {
    for (let k = Math.max(0, Math.floor((fromMs - dur - s) / WEEK)); out.length < cap; k++) {
      const t = s + k * WEEK;
      if (t >= toMs || t >= untilMs) break;
      if (hit(t)) out.push(t);
    }
    return out;
  }
  const b = new Date(s), y0 = b.getUTCFullYear(), m0 = b.getUTCMonth(), dd = b.getUTCDate();
  const f = new Date(Math.max(s, fromMs - dur));
  for (let k = Math.max(0, (f.getUTCFullYear() - y0) * 12 + f.getUTCMonth() - m0 - 1); out.length < cap && k < 2400; k++) {
    const y = y0 + Math.floor((m0 + k) / 12), m = (m0 + k) % 12;
    const t = Date.UTC(y, m, Math.min(dd, daysIn(y, m)), b.getUTCHours(), b.getUTCMinutes(), b.getUTCSeconds());
    if (t >= toMs || t >= untilMs) break;
    if (hit(t)) out.push(t);
  }
  return out;
}
const evObj = (e) => ({ startsMs: new Date(e.starts_at).getTime(), endsMs: e.ends_at ? new Date(e.ends_at).getTime() : null, recur: e.recur, untilDay: dayText(e.recur_until) });
const occDay = (t) => new Date(t).toISOString().slice(0, 10);

async function rsvpCounts(sql, ids, occs, who) {
  if (!ids.length) return new Map();
  const rows = await sql`SELECT event_id, occ, answer, xuid FROM biz_event_rsvp WHERE event_id = ANY(${ids}::bigint[]) AND occ = ANY(${occs}::text[])`;
  const m = new Map();
  for (const r of rows) {
    const k = `${r.event_id}:${r.occ}`, x = m.get(k) || { yes: 0, maybe: 0, no: 0, mine: null };
    x[r.answer]++; if (r.xuid === who) x.mine = r.answer; m.set(k, x);
  }
  return m;
}
async function upcoming(sql, id, n) {
  const now = Date.now();
  const evs = await sql`SELECT * FROM biz_events WHERE company_id = ${id}::bigint AND (recur <> 'none' OR COALESCE(ends_at, starts_at) >= now() - interval '1 hour') AND (recur_until IS NULL OR recur_until >= current_date) ORDER BY starts_at LIMIT ${LIMITS.events}::int`;
  const out = [];
  for (const e of evs) for (const t of occurrences(evObj(e), now - 36e5, now + 62 * DAY, 8)) out.push({ id: Number(e.id), title: e.title, kind: e.kind, start: new Date(t).toISOString(), allDay: e.all_day, occ: occDay(t) });
  return out.sort((a, b) => a.start.localeCompare(b.start)).slice(0, n);
}
export const calendarView = R(null, false, async (g) => {
  const from = day(g.url.searchParams.get("from"), "From", { optional: false }), to = day(g.url.searchParams.get("to"), "To", { optional: false });
  const fromMs = new Date(`${from}T00:00:00Z`).getTime(), toMs = new Date(`${to}T00:00:00Z`).getTime() + DAY;
  if (toMs <= fromMs || toMs - fromMs > 70 * DAY) throw new HttpError(400, "Choose a range of up to 10 weeks.");
  const evs = await g.sql`SELECT * FROM biz_events WHERE company_id = ${g.id}::bigint AND starts_at < ${new Date(toMs).toISOString()}::timestamptz ORDER BY starts_at LIMIT ${LIMITS.events}::int`;
  const items = [];
  const rows = [];
  for (const e of evs) for (const t of occurrences(evObj(e), fromMs, toMs)) rows.push({ e, t });
  const counts = await rsvpCounts(g.sql, [...new Set(rows.map((r) => Number(r.e.id)))], [...new Set(rows.map((r) => occDay(r.t)))], g.who.xuid);
  for (const { e, t } of rows) {
    const occ = occDay(t), dur = e.ends_at ? new Date(e.ends_at).getTime() - new Date(e.starts_at).getTime() : 0;
    items.push({ type: "event", id: Number(e.id), occ, title: e.title, body: e.body, kind: e.kind, start: new Date(t).toISOString(), end: dur ? new Date(t + dur).toISOString() : null, allDay: e.all_day, recur: e.recur, until: dayText(e.recur_until),
      by: e.created_by_name, canEdit: g.caps.lead || e.created_by === g.who.xuid, rsvp: counts.get(`${e.id}:${occ}`) || { yes: 0, maybe: 0, no: 0, mine: null } });
  }
  const f = new Date(fromMs).toISOString().slice(0, 10), tt = new Date(toMs - 1).toISOString().slice(0, 10);
  const tasks = await g.sql`SELECT id, title, status, due::text AS due, assignee_name FROM biz_tasks WHERE company_id = ${g.id}::bigint AND due >= ${f}::date AND due <= ${tt}::date ORDER BY due LIMIT 200`;
  for (const t of tasks) items.push({ type: "task", id: Number(t.id), title: t.title, day: t.due, done: t.status === "done", who: t.assignee_name });
  const goals = await g.sql`SELECT id, title, due::text AS due FROM biz_goals WHERE company_id = ${g.id}::bigint AND status = 'active' AND due >= ${f}::date AND due <= ${tt}::date LIMIT 50`;
  for (const x of goals) items.push({ type: "goal", id: Number(x.id), title: x.title, day: x.due });
  // payday: days payroll was paid (from the company log) and the next day it can be run
  const paid = await g.sql`SELECT created_at FROM company_log WHERE company_id = ${g.id}::bigint AND action = 'payroll' AND created_at >= ${new Date(fromMs).toISOString()}::timestamptz AND created_at < ${new Date(toMs).toISOString()}::timestamptz LIMIT 80`;
  for (const p of paid) items.push({ type: "payday", day: new Date(p.created_at).toISOString().slice(0, 10), title: "Payday", paid: true });
  const [emp] = await g.sql`SELECT count(*)::int AS n FROM company_employees WHERE company_id = ${g.id}::bigint AND wage_cents > 0`;
  if (emp.n && g.c.last_payroll_at) { const nx = new Date(new Date(g.c.last_payroll_at).getTime() + DAY); if (nx.getTime() >= fromMs && nx.getTime() < toMs) items.push({ type: "payday", day: nx.toISOString().slice(0, 10), title: "Payday can run", paid: false }); }
  return json({ ok: true, from, to, items });
});
async function readEvent(g, b, F, old = null) {
  const has = (k) => old === null || Object.prototype.hasOwnProperty.call(b, k);
  const title = has("title") ? F.strict(b.title, 100, "Title") : old.title;
  const desc = has("body") ? F.strict(b.body, 500, "Details", { optional: true }) : old.body;
  const kind = has("kind") ? pick(b.kind || "meeting", ["meeting", "launch", "payday", "other"], "Type") : old.kind;
  const allDay = has("allDay") ? Boolean(b.allDay) : old.all_day;
  let starts = old ? new Date(old.starts_at) : null, ends = old?.ends_at ? new Date(old.ends_at) : null;
  if (has("startsAt")) { starts = new Date(b.startsAt); if (Number.isNaN(starts.getTime())) throw new HttpError(400, "Start: pick a date and time."); }
  if (has("endsAt")) { ends = b.endsAt ? new Date(b.endsAt) : null; if (ends && Number.isNaN(ends.getTime())) throw new HttpError(400, "End: pick a date and time."); }
  const y = new Date().getUTCFullYear();
  if (starts.getUTCFullYear() < y - 1 || starts.getUTCFullYear() > y + 3) throw new HttpError(400, "Start: that date is too far away.");
  if (allDay) { starts = new Date(Date.UTC(starts.getUTCFullYear(), starts.getUTCMonth(), starts.getUTCDate())); ends = null; }
  if (ends && (ends <= starts || ends - starts > 14 * DAY)) throw new HttpError(400, "End: it has to be after the start, and within 14 days.");
  const recur = has("recur") ? pick(b.recur || "none", ["none", "weekly", "monthly"], "Repeat") : old.recur;
  const until = has("until") ? day(b.until, "Repeat until", { pastYears: 1, futureYears: 5 }) : dayText(old?.recur_until);
  if (until && until < starts.toISOString().slice(0, 10)) throw new HttpError(400, "Repeat until: that's before the start.");
  return { title, desc, kind, allDay, starts: starts.toISOString(), ends: ends ? ends.toISOString() : null, recur, until: recur === "none" ? null : until };
}
async function loadEvent(g, eid) {
  const [e] = await g.sql`SELECT * FROM biz_events WHERE id = ${posInt(eid, "Event")}::bigint AND company_id = ${g.id}::bigint`;
  if (!e) throw new HttpError(404, "That event isn't here any more.");
  return e;
}
export const eventCreate = R(null, true, async (g) => {
  const F = await mkFilter(g.sql), e = await readEvent(g, await body(g), F);
  const [r] = await g.sql`INSERT INTO biz_events (company_id, title, body, kind, starts_at, ends_at, all_day, recur, recur_until, created_by, created_by_name)
                           SELECT ${g.id}::bigint, ${e.title}::text, ${e.desc}::text, ${e.kind}::text, ${e.starts}::timestamptz, ${e.ends}::timestamptz, ${e.allDay}::boolean, ${e.recur}::text, ${e.until}::date, ${g.who.xuid}::text, ${g.who.name}::text
                            WHERE (SELECT count(*) FROM biz_events WHERE company_id = ${g.id}::bigint) < ${LIMITS.events}::int RETURNING id`;
  if (!r) throw new HttpError(409, `A company can have ${LIMITS.events} events. Delete old ones first.`);
  await tlog(g.sql, g.id, "event", r.id, g.who, "scheduled", e.title);
  return json({ ok: true, id: Number(r.id), message: "Event added." });
});
export const eventUpdate = R(null, true, async (g) => {
  const old = await loadEvent(g, g.params.eid);
  if (!(g.caps.lead || old.created_by === g.who.xuid)) throw new HttpError(403, "Only the person who made an event, or a Manager or Founder, can change it.");
  const F = await mkFilter(g.sql), e = await readEvent(g, await body(g), F, old);
  await g.sql`UPDATE biz_events SET title = ${e.title}::text, body = ${e.desc}::text, kind = ${e.kind}::text, starts_at = ${e.starts}::timestamptz, ends_at = ${e.ends}::timestamptz, all_day = ${e.allDay}::boolean, recur = ${e.recur}::text, recur_until = ${e.until}::date WHERE id = ${Number(old.id)}::bigint AND company_id = ${g.id}::bigint`;
  if (e.starts !== new Date(old.starts_at).toISOString()) await g.sql`DELETE FROM biz_event_reminders WHERE event_id = ${Number(old.id)}::bigint`;
  await tlog(g.sql, g.id, "event", old.id, g.who, "changed an event", e.title);
  return json({ ok: true, message: "Saved." });
});
export const eventDelete = R(null, true, async (g) => {
  const e = await loadEvent(g, g.params.eid);
  if (!(g.caps.lead || e.created_by === g.who.xuid)) throw new HttpError(403, "Only the person who made an event, or a Manager or Founder, can delete it.");
  await g.sql`DELETE FROM biz_events WHERE id = ${Number(e.id)}::bigint AND company_id = ${g.id}::bigint`;
  await tlog(g.sql, g.id, "event", e.id, g.who, "deleted an event", e.title);
  return json({ ok: true, message: "Event deleted." });
});
export const eventRsvp = R(null, true, async (g) => {
  const e = await loadEvent(g, g.params.eid), b = await body(g);
  const answer = pick(b.answer, ["yes", "maybe", "no", "none"], "Answer");
  const occ = day(b.occ || dayText(e.starts_at), "Day", { optional: false });
  if (answer === "none") await g.sql`DELETE FROM biz_event_rsvp WHERE event_id = ${Number(e.id)}::bigint AND occ = ${occ}::text AND xuid = ${g.who.xuid}::text`;
  else await g.sql`INSERT INTO biz_event_rsvp (event_id, occ, xuid, name, answer) VALUES (${Number(e.id)}::bigint, ${occ}::text, ${g.who.xuid}::text, ${g.who.name}::text, ${answer}::text) ON CONFLICT (event_id, occ, xuid) DO UPDATE SET answer = EXCLUDED.answer, name = EXCLUDED.name`;
  return json({ ok: true });
});
export const eventWho = R(null, false, async (g) => {
  const e = await loadEvent(g, g.params.eid), occ = day(g.url.searchParams.get("occ") || dayText(e.starts_at), "Day", { optional: false });
  const rows = await g.sql`SELECT name, answer FROM biz_event_rsvp WHERE event_id = ${Number(e.id)}::bigint AND occ = ${occ}::text ORDER BY name LIMIT 200`;
  return json({ ok: true, answers: rows });
});

// =====================================================================================================================
// 5. CRM
// =====================================================================================================================
const contactShape = (c) => ({
  id: Number(c.id), kind: c.kind, name: c.name, companyId: c.ref_company_id ? Number(c.ref_company_id) : null, stage: c.stage, valueCents: Number(c.value_cents), tags: c.tags || [],
  nextFollowUp: dayText(c.next_follow_up), overdue: Boolean(c.next_follow_up && !["won", "lost"].includes(c.stage) && dayText(c.next_follow_up) < todayIso()),
  owner: c.owner_xuid ? { xuid: c.owner_xuid, name: c.owner_name } : null, createdAt: c.created_at, updatedAt: c.updated_at, notes: Number(c.notes ?? 0),
});
async function loadContact(g, cid) {
  const [c] = await g.sql`SELECT c.*, (SELECT count(*)::int FROM biz_contact_notes n WHERE n.contact_id = c.id) AS notes FROM biz_contacts c WHERE c.id = ${posInt(cid, "Contact")}::bigint AND c.company_id = ${g.id}::bigint`;
  if (!c) throw new HttpError(404, "That contact isn't here any more.");
  return c;
}
export const crmList = R("crm", false, async (g) => {
  const rows = await g.sql`SELECT c.*, (SELECT count(*)::int FROM biz_contact_notes n WHERE n.contact_id = c.id) AS notes FROM biz_contacts c WHERE c.company_id = ${g.id}::bigint ORDER BY c.updated_at DESC LIMIT ${LIMITS.contacts}::int`;
  return json({ ok: true, contacts: rows.map(contactShape), limit: LIMITS.contacts });
});
export const crmLookup = R("crm", false, async (g) => {
  await rateLimit(g.env, "POLL_LIMITER", `bztool-find:${g.who.user.id}`);
  const q = String(g.url.searchParams.get("q") || "").trim();
  if (q.length < 2) return json({ ok: true, companies: [], players: [] });
  const [companies, players] = await Promise.all([
    g.sql`SELECT id, name, ticker FROM companies WHERE status = 'active' AND visibility = 'public' AND id <> ${g.id}::bigint AND (name ILIKE ${like(q)}::text OR ticker ILIKE ${like(q)}::text) ORDER BY name LIMIT 6`,
    g.sql`SELECT gamertag FROM players WHERE gamertag ILIKE ${like(q)}::text ORDER BY gamertag LIMIT 6`,
  ]);
  return json({ ok: true, companies: companies.map((c) => ({ id: Number(c.id), name: c.name, ticker: c.ticker })), players: players.map((p) => ({ name: p.gamertag })) });
});
async function readContact(g, b, F, old = null) {
  const has = (k) => old === null || Object.prototype.hasOwnProperty.call(b, k);
  let kind = old?.kind || pick(b.kind || "other", ["company", "player", "other"], "Type"), name = old?.name || "", refCompany = old?.ref_company_id ? Number(old.ref_company_id) : null, refXuid = old?.ref_xuid || null;
  if (!old) {
    if (kind === "company") {
      const [c] = await g.sql`SELECT id, name FROM companies WHERE id = ${posInt(b.companyId, "Company")}::bigint AND status = 'active' AND visibility = 'public' AND id <> ${g.id}::bigint`;
      if (!c) throw new HttpError(404, "That company isn't listed.");
      name = c.name; refCompany = Number(c.id);
    } else if (kind === "player") {
      const [p] = await g.sql`SELECT xuid, gamertag FROM players WHERE lower(gamertag) = lower(${F.light(b.name, 40, "Player")}::text) LIMIT 1`;
      if (!p) throw new HttpError(404, "No player with that gamertag has joined GalaxySMP.");
      name = p.gamertag; refXuid = p.xuid;
    } else name = F.light(b.name, 60, "Name");
  } else if (has("name") && kind === "other") name = F.light(b.name, 60, "Name");
  const stage = has("stage") ? pick(b.stage || "lead", STAGES, "Stage") : old.stage;
  const value = has("valueCents") ? cents(b.valueCents || 0, "Value", { allowZero: true }) : Number(old.value_cents);
  const next = has("nextFollowUp") ? day(b.nextFollowUp, "Follow-up date", { pastYears: 10, futureYears: 5 }) : dayText(old.next_follow_up);
  const tags = has("tags") ? readLabels(F, b.tags) : old.tags;
  const owner = Object.prototype.hasOwnProperty.call(b, "owner") ? (b.owner ? await memberOrThrow(g.sql, g.c, b.owner, "The owner") : { xuid: null, name: "" }) : { xuid: old ? old.owner_xuid : g.who.xuid, name: old ? old.owner_name : g.who.name };
  return { kind, name, refCompany, refXuid, stage, value, next, tags, owner };
}
export const crmCreate = R("crm", true, async (g) => {
  const F = await mkFilter(g.sql), c = await readContact(g, await body(g), F);
  const [r] = await g.sql`INSERT INTO biz_contacts (company_id, kind, name, ref_company_id, ref_xuid, stage, value_cents, tags, next_follow_up, owner_xuid, owner_name, created_by, created_by_name)
                           SELECT ${g.id}::bigint, ${c.kind}::text, ${c.name}::text, ${c.refCompany}::bigint, ${c.refXuid}::text, ${c.stage}::text, ${c.value}::bigint, ${JSON.stringify(c.tags)}::jsonb, ${c.next}::date, ${c.owner.xuid}::text, ${c.owner.name || ""}::text, ${g.who.xuid}::text, ${g.who.name}::text
                            WHERE (SELECT count(*) FROM biz_contacts WHERE company_id = ${g.id}::bigint) < ${LIMITS.contacts}::int RETURNING id`;
  if (!r) throw new HttpError(409, `You have ${LIMITS.contacts} contacts. Delete some you no longer need.`);
  await tlog(g.sql, g.id, "crm", r.id, g.who, "added a contact", c.name, "crm");
  return json({ ok: true, id: Number(r.id), message: "Contact added." });
});
export const crmUpdate = R("crm", true, async (g) => {
  const old = await loadContact(g, g.params.cid), F = await mkFilter(g.sql), c = await readContact(g, await body(g), F, old);
  await g.sql`UPDATE biz_contacts SET name = ${c.name}::text, stage = ${c.stage}::text, value_cents = ${c.value}::bigint, tags = ${JSON.stringify(c.tags)}::jsonb, next_follow_up = ${c.next}::date, owner_xuid = ${c.owner.xuid}::text, owner_name = ${c.owner.name || ""}::text, updated_at = now() WHERE id = ${Number(old.id)}::bigint AND company_id = ${g.id}::bigint`;
  if (c.stage !== old.stage) await tlog(g.sql, g.id, "crm", old.id, g.who, "moved a contact", `${c.name}: ${old.stage} to ${c.stage}`, "crm");
  return json({ ok: true, message: "Saved." });
});
export const crmDelete = R("crm", true, async (g) => {
  const c = await loadContact(g, g.params.cid);
  if (!(g.caps.lead || c.created_by === g.who.xuid)) throw new HttpError(403, "Only the person who added a contact, or a Manager or Founder, can delete it.");
  await g.sql`DELETE FROM biz_contacts WHERE id = ${Number(c.id)}::bigint AND company_id = ${g.id}::bigint`;
  await tlog(g.sql, g.id, "crm", c.id, g.who, "deleted a contact", c.name, "crm");
  return json({ ok: true, message: "Contact deleted." });
});
export const crmGet = R("crm", false, async (g) => {
  const c = await loadContact(g, g.params.cid);
  const notes = await g.sql`SELECT id, name, body, created_at, xuid FROM biz_contact_notes WHERE contact_id = ${Number(c.id)}::bigint ORDER BY id DESC LIMIT ${LIMITS.contactNotes}::int`;
  return json({ ok: true, contact: contactShape(c), notes: notes.map((n) => ({ id: Number(n.id), name: n.name, body: n.body, at: n.created_at, canDelete: n.xuid === g.who.xuid || g.caps.lead })) });
});
export const crmNote = R("crm", true, async (g) => {
  const c = await loadContact(g, g.params.cid), F = await mkFilter(g.sql);
  const text = F.strict((await body(g)).body, 600, "Note");
  const [r] = await g.sql`INSERT INTO biz_contact_notes (contact_id, company_id, xuid, name, body) SELECT ${Number(c.id)}::bigint, ${g.id}::bigint, ${g.who.xuid}::text, ${g.who.name}::text, ${text}::text
                           WHERE (SELECT count(*) FROM biz_contact_notes WHERE contact_id = ${Number(c.id)}::bigint) < ${LIMITS.contactNotes}::int RETURNING id`;
  if (!r) throw new HttpError(409, "This contact has a lot of notes already.");
  await g.sql`UPDATE biz_contacts SET updated_at = now() WHERE id = ${Number(c.id)}::bigint`;
  return json({ ok: true });
});
export const crmNoteDelete = R("crm", true, async (g) => {
  const [n] = await g.sql`SELECT xuid FROM biz_contact_notes WHERE id = ${posInt(g.params.nid, "Note")}::bigint AND contact_id = ${posInt(g.params.cid, "Contact")}::bigint AND company_id = ${g.id}::bigint`;
  if (!n) throw new HttpError(404, "That note isn't here any more.");
  if (n.xuid !== g.who.xuid && !g.caps.lead) throw new HttpError(403, "You can delete your own notes. Managers and Founders can delete any.");
  await g.sql`DELETE FROM biz_contact_notes WHERE id = ${posInt(g.params.nid, "Note")}::bigint`;
  return json({ ok: true });
});

// For the "Today" briefing: customers and leads that are due for a follow-up (today or earlier) in companies where this player may use the CRM.
export async function followUpsFor(env, sql, xuid, max = 10) {
  if (!xuid) return [];
  try {
    if (!(await hasTable(sql, "biz_contacts"))) return [];
    const cos = await sql`SELECT c.* FROM companies c WHERE c.status = 'active' AND c.frozen_at IS NULL AND (c.owner_xuid = ${xuid}::text
                            OR EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = c.id AND m.xuid = ${xuid}::text)
                            OR EXISTS (SELECT 1 FROM company_employees e WHERE e.company_id = c.id AND e.xuid = ${xuid}::text)) LIMIT 12`;
    const out = [];
    for (const c of cos) {
      const caps = capsOf(await permsOf(sql, c, xuid));
      if (!caps.crm) continue;
      const rows = await sql`SELECT id, name, stage, value_cents, next_follow_up::text AS due FROM biz_contacts WHERE company_id = ${Number(c.id)}::bigint AND next_follow_up <= current_date AND stage NOT IN ('won', 'lost')
                              AND (${caps.lead}::boolean OR owner_xuid IS NULL OR owner_xuid = ${xuid}::text) ORDER BY next_follow_up, id LIMIT ${max}::int`;
      for (const r of rows) out.push({ companyId: Number(c.id), company: c.name, contactId: Number(r.id), name: r.name, stage: r.stage, valueCents: Number(r.value_cents), due: r.due, overdue: r.due < todayIso(), url: `/biz/#/m/${c.id}/tools` });
    }
    return out.sort((a, b) => a.due.localeCompare(b.due)).slice(0, max);
  } catch (e) { console.error("follow-ups failed", e); return []; }
}

// =====================================================================================================================
// 6. Expenses and budgets (bookkeeping only: nothing here moves money)
// =====================================================================================================================
const monthOf = (v, label = "Month") => { const s = String(v || todayIso().slice(0, 7)); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw new HttpError(400, `${label}: use a month like 2026-03.`); return s; };
const addMonths = (m, n) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
async function spendByCategory(sql, id, month) {
  const rows = await sql`SELECT category, sum(amount_cents)::bigint AS c FROM biz_expenses WHERE company_id = ${id}::bigint AND kind = 'expense' AND day >= ${month + "-01"}::date AND day < ${addMonths(month, 1) + "-01"}::date GROUP BY category`;
  return new Map(rows.map((r) => [r.category, Number(r.c)]));
}
const expShape = (e) => ({ id: Number(e.id), kind: e.kind, cents: Number(e.amount_cents), category: e.category, note: e.note, day: dayText(e.day), by: e.created_by_name, repeat: Boolean(e.repeat_monthly) });
export const expensesView = R("finance", false, async (g) => {
  const month = monthOf(g.url.searchParams.get("month"));
  const first = month + "-01", next = addMonths(month, 1) + "-01", from6 = addMonths(month, -5) + "-01";
  const [rows, budgets, series] = await Promise.all([
    g.sql`SELECT * FROM biz_expenses WHERE company_id = ${g.id}::bigint AND day >= ${first}::date AND day < ${next}::date ORDER BY day DESC, id DESC LIMIT 300`,
    g.sql`SELECT category, limit_cents FROM biz_budgets WHERE company_id = ${g.id}::bigint ORDER BY category`,
    g.sql`SELECT to_char(day, 'YYYY-MM') AS m, kind, sum(amount_cents)::bigint AS c FROM biz_expenses WHERE company_id = ${g.id}::bigint AND day >= ${from6}::date AND day < ${next}::date GROUP BY 1, 2`,
  ]);
  const spent = await spendByCategory(g.sql, g.id, month);
  const lim = new Map(budgets.map((b) => [b.category, Number(b.limit_cents)]));
  const cats = [...new Set([...spent.keys(), ...lim.keys()])].sort();
  const byCategory = cats.map((c) => { const s = spent.get(c) || 0, l = lim.get(c) || 0; return { category: c, spent: s, limit: l, pct: l ? s / l : 0, state: !l ? "none" : s > l ? "over" : s >= l * 0.8 ? "near" : "ok" }; });
  const income = rows.filter((r) => r.kind === "income").reduce((a, r) => a + Number(r.amount_cents), 0);
  const expense = rows.filter((r) => r.kind === "expense").reduce((a, r) => a + Number(r.amount_cents), 0);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5));
  const sv = new Map(series.map((s) => [`${s.m}:${s.kind}`, Number(s.c)]));
  return json({ ok: true, month, entries: rows.map(expShape), totals: { income, expense, net: income - expense }, byCategory, budgets: budgets.map((b) => ({ category: b.category, limit: Number(b.limit_cents) })),
    trend: months.map((m) => ({ month: m, income: sv.get(`${m}:income`) || 0, expense: sv.get(`${m}:expense`) || 0 })), categories: { expense: EXPENSE_CATEGORIES, income: INCOME_CATEGORIES } });
});
export const expensesExport = R("finance", false, async (g) => {
  const rows = await g.sql`SELECT * FROM biz_expenses WHERE company_id = ${g.id}::bigint ORDER BY day DESC, id DESC LIMIT ${LIMITS.expenses}::int`;
  return json({ ok: true, entries: rows.map(expShape) });
});
export const expenseAdd = R("finance", true, async (g) => {
  const b = await body(g), F = await mkFilter(g.sql);
  const kind = pick(b.kind || "expense", ["expense", "income"], "Type");
  const category = pick(b.category || "Other", kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES, "Category");
  const amount = cents(b.cents, "Amount"), note = F.light(b.note, 120, "Note", { optional: true });
  const d = day(b.day || todayIso(), "Date", { optional: false, pastYears: 3, futureYears: 0 });
  if (d > new Date(Date.now() + DAY).toISOString().slice(0, 10)) throw new HttpError(400, "Date: entries can't be in the future.");
  const [r] = await g.sql`INSERT INTO biz_expenses (company_id, kind, amount_cents, category, note, day, created_by, created_by_name, repeat_monthly)
                           SELECT ${g.id}::bigint, ${kind}::text, ${amount}::bigint, ${category}::text, ${note}::text, ${d}::date, ${g.who.xuid}::text, ${g.who.name}::text, ${Boolean(b.repeat)}::boolean
                            WHERE (SELECT count(*) FROM biz_expenses WHERE company_id = ${g.id}::bigint) < ${LIMITS.expenses}::int RETURNING id`;
  if (!r) throw new HttpError(409, `The books hold ${LIMITS.expenses} entries. Export them as a CSV file and delete the old ones.`);
  await tlog(g.sql, g.id, "expense", r.id, g.who, kind === "income" ? "logged income" : "logged an expense", `${category} ${money(amount)}`, "finance");
  const month = d.slice(0, 7);
  let warn = null;
  if (kind === "expense") {
    const [bud] = await g.sql`SELECT limit_cents FROM biz_budgets WHERE company_id = ${g.id}::bigint AND category = ${category}::text`;
    if (bud) { const s = (await spendByCategory(g.sql, g.id, month)).get(category) || 0; if (s > Number(bud.limit_cents)) warn = `${category} is over budget this month (${money(s)} of ${money(bud.limit_cents)}).`; else if (s >= Number(bud.limit_cents) * 0.8) warn = `${category} is at ${Math.round((s / Number(bud.limit_cents)) * 100)}% of its budget.`; }
  }
  return json({ ok: true, id: Number(r.id), warning: warn, message: "Logged. This is bookkeeping only; no money moved." });
});
export const expenseUpdate = R("finance", true, async (g) => {
  const [e] = await g.sql`SELECT * FROM biz_expenses WHERE id = ${posInt(g.params.eid, "Entry")}::bigint AND company_id = ${g.id}::bigint`;
  if (!e) throw new HttpError(404, "That entry isn't here any more.");
  const b = await body(g), F = await mkFilter(g.sql), has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  const category = has("category") ? pick(b.category, e.kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES, "Category") : e.category;
  const amount = has("cents") ? cents(b.cents, "Amount") : Number(e.amount_cents), note = has("note") ? F.light(b.note, 120, "Note", { optional: true }) : e.note;
  const d = has("day") ? day(b.day, "Date", { optional: false, pastYears: 3, futureYears: 0 }) : dayText(e.day);
  const repeat = has("repeat") ? Boolean(b.repeat) : Boolean(e.repeat_monthly);
  await g.sql`UPDATE biz_expenses SET category = ${category}::text, amount_cents = ${amount}::bigint, note = ${note}::text, day = ${d}::date, repeat_monthly = ${repeat}::boolean WHERE id = ${Number(e.id)}::bigint AND company_id = ${g.id}::bigint`;
  await tlog(g.sql, g.id, "expense", e.id, g.who, "changed an entry", `${category} ${money(amount)}`, "finance");
  return json({ ok: true });
});
export const expenseDelete = R("finance", true, async (g) => {
  const r = await g.sql`DELETE FROM biz_expenses WHERE id = ${posInt(g.params.eid, "Entry")}::bigint AND company_id = ${g.id}::bigint RETURNING category, amount_cents`;
  if (!r.length) throw new HttpError(404, "That entry isn't here any more.");
  await tlog(g.sql, g.id, "expense", g.params.eid, g.who, "deleted an entry", `${r[0].category} ${money(r[0].amount_cents)}`, "finance");
  return json({ ok: true });
});
export const budgetSet = R("finance", true, async (g) => {
  const b = await body(g), category = pick(b.category, EXPENSE_CATEGORIES, "Category");
  if (b.cents === 0 || b.cents === null || b.cents === "") { await g.sql`DELETE FROM biz_budgets WHERE company_id = ${g.id}::bigint AND category = ${category}::text`; return json({ ok: true, message: "Budget removed." }); }
  const limitC = cents(b.cents, "Budget");
  const [r] = await g.sql`INSERT INTO biz_budgets (company_id, category, limit_cents) VALUES (${g.id}::bigint, ${category}::text, ${limitC}::bigint) ON CONFLICT (company_id, category) DO UPDATE SET limit_cents = EXCLUDED.limit_cents RETURNING category`;
  return json({ ok: true, category: r.category, message: "Budget saved." });
});

// =====================================================================================================================
// 7. Announcements
// =====================================================================================================================
async function annLoad(g, aid) {
  const [a] = await g.sql`SELECT * FROM biz_announcements WHERE id = ${posInt(aid, "Announcement")}::bigint AND company_id = ${g.id}::bigint`;
  if (!a) throw new HttpError(404, "That announcement isn't here any more.");
  return a;
}
export const announcementsList = R(null, false, async (g) => {
  const rows = await g.sql`SELECT a.*, r.read_at, r.acked_at FROM biz_announcements a LEFT JOIN biz_announcement_reads r ON r.announcement_id = a.id AND r.xuid = ${g.who.xuid}::text
                            WHERE a.company_id = ${g.id}::bigint ORDER BY a.pinned DESC, a.id DESC LIMIT ${LIMITS.announcements}::int`;
  const team = await teamMembers(g.sql, g.c);
  const reads = await g.sql`SELECT announcement_id, xuid, name, read_at, acked_at FROM biz_announcement_reads WHERE announcement_id = ANY(${rows.map((r) => Number(r.id))}::bigint[])`;
  const by = new Map();
  for (const r of reads) { const l = by.get(Number(r.announcement_id)) || []; l.push(r); by.set(Number(r.announcement_id), l); }
  return json({ ok: true, canPost: g.caps.announce, teamSize: team.length, announcements: rows.map((a) => {
    const rs = by.get(Number(a.id)) || [], mineAuthor = a.author_xuid === g.who.xuid, manage = mineAuthor || g.caps.lead;
    const out = { id: Number(a.id), title: a.title, body: a.body, pinned: a.pinned, needAck: a.need_ack, author: a.author_name, createdAt: a.created_at, read: Boolean(a.read_at), acked: Boolean(a.acked_at), canManage: manage };
    if (manage) {
      const seen = new Map(rs.map((r) => [r.xuid, r]));
      out.counts = { read: rs.length, acked: rs.filter((r) => r.acked_at).length, total: team.length };
      out.receipts = team.map((m) => ({ name: m.name, read: seen.has(m.xuid), acked: Boolean(seen.get(m.xuid)?.acked_at) }));
    }
    return out;
  }) });
});
export const announcementPost = R("announce", true, async (g) => {
  const b = await body(g), F = await mkFilter(g.sql);
  const title = F.strict(b.title, 100, "Title"), text = F.strict(b.body, 1500, "Message", { optional: true });
  const [r] = await g.sql`INSERT INTO biz_announcements (company_id, title, body, need_ack, author_xuid, author_name)
                           SELECT ${g.id}::bigint, ${title}::text, ${text}::text, ${Boolean(b.needAck)}::boolean, ${g.who.xuid}::text, ${g.who.name}::text
                            WHERE (SELECT count(*) FROM biz_announcements WHERE company_id = ${g.id}::bigint) < ${LIMITS.announcements}::int RETURNING id`;
  if (!r) throw new HttpError(409, `You have ${LIMITS.announcements} announcements. Delete some old ones first.`);
  await g.sql`INSERT INTO biz_announcement_reads (announcement_id, xuid, name, read_at) VALUES (${Number(r.id)}::bigint, ${g.who.xuid}::text, ${g.who.name}::text, now()) ON CONFLICT DO NOTHING`;
  await tlog(g.sql, g.id, "announcement", r.id, g.who, "posted an announcement", title);
  const team = await teamMembers(g.sql, g.c);
  await tell(g.env, g.sql, team.map((m) => m.xuid).filter((x) => x !== g.who.xuid).slice(0, 60), `Announcement at ${g.c.name}`, title, `bzann-${r.id}`, link(g.id));
  return json({ ok: true, id: Number(r.id), message: "Posted to the team." });
});
export const announcementPin = R("announce", true, async (g) => {
  const a = await annLoad(g, g.params.aid), pin = Boolean((await body(g)).pinned);
  if (pin && !a.pinned) {
    const r = await g.sql`UPDATE biz_announcements SET pinned = true WHERE id = ${Number(a.id)}::bigint AND (SELECT count(*) FROM biz_announcements WHERE company_id = ${g.id}::bigint AND pinned) < ${LIMITS.pinned}::int RETURNING id`;
    if (!r.length) throw new HttpError(409, `You can pin up to ${LIMITS.pinned} announcements. Unpin one first.`);
  } else await g.sql`UPDATE biz_announcements SET pinned = ${pin}::boolean WHERE id = ${Number(a.id)}::bigint`;
  return json({ ok: true });
});
export const announcementDelete = R("announce", true, async (g) => {
  const a = await annLoad(g, g.params.aid);
  await g.sql`DELETE FROM biz_announcements WHERE id = ${Number(a.id)}::bigint AND company_id = ${g.id}::bigint`;
  await tlog(g.sql, g.id, "announcement", a.id, g.who, "removed an announcement", a.title);
  return json({ ok: true, message: "Announcement removed." });
});
// The browser says "I showed these": read receipts. Safe to repeat.
export const announcementsRead = R(null, true, async (g) => {
  const b = await body(g), ids = Array.isArray(b.ids) ? b.ids : [];
  const list = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 30);
  if (list.length) await g.sql`INSERT INTO biz_announcement_reads (announcement_id, xuid, name) SELECT a.id, ${g.who.xuid}::text, ${g.who.name}::text FROM biz_announcements a WHERE a.company_id = ${g.id}::bigint AND a.id = ANY(${list}::bigint[]) ON CONFLICT DO NOTHING`;
  return json({ ok: true });
});
export const announcementAck = R(null, true, async (g) => {
  const a = await annLoad(g, g.params.aid);
  await g.sql`INSERT INTO biz_announcement_reads (announcement_id, xuid, name, acked_at) VALUES (${Number(a.id)}::bigint, ${g.who.xuid}::text, ${g.who.name}::text, now())
              ON CONFLICT (announcement_id, xuid) DO UPDATE SET acked_at = COALESCE(biz_announcement_reads.acked_at, now())`;
  return json({ ok: true, message: "Thanks, noted." });
});

// =====================================================================================================================
// 8. Company activity feed
// =====================================================================================================================
export const activityFeed = R(null, false, async (g) => {
  const before = g.url.searchParams.get("before") ? new Date(g.url.searchParams.get("before")) : new Date(Date.now() + 1000);
  if (Number.isNaN(before.getTime())) throw new HttpError(400, "That isn't a valid time.");
  const vis = ["team", ...(g.caps.lead ? ["lead"] : []), ...(g.caps.finance ? ["finance"] : []), ...(g.caps.crm ? ["crm"] : [])];
  const mine = await g.sql`SELECT id, kind, ref_id, actor_name, action, detail, created_at FROM biz_tool_log WHERE company_id = ${g.id}::bigint AND vis = ANY(${vis}::text[]) AND created_at < ${before.toISOString()}::timestamptz ORDER BY created_at DESC, id DESC LIMIT 40`;
  // the existing management log (payroll, hiring, shares...) is for the Founder and Co-Founders
  const mgmt = g.role === "founder" || g.role === "cofounder" ? await g.sql`SELECT id, actor, action, detail, created_at FROM company_log WHERE company_id = ${g.id}::bigint AND created_at < ${before.toISOString()}::timestamptz ORDER BY created_at DESC, id DESC LIMIT 40` : [];
  const items = [
    ...mine.map((r) => ({ source: r.kind, refId: r.ref_id ? Number(r.ref_id) : null, who: r.actor_name, action: r.action, detail: r.detail, at: iso(r.created_at) })),
    ...mgmt.map((r) => ({ source: "company", refId: null, who: r.actor, action: r.action, detail: r.detail, at: iso(r.created_at) })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
  return json({ ok: true, items, more: items.length === 40 });
});

// =====================================================================================================================
// Scheduled job (every 5 minutes). Safe to run twice: each notice is claimed by one guarded statement first.
// =====================================================================================================================
export async function cron(env) {
  const sql = getDb(env);
  if (!(await hasTable(sql, "biz_tasks"))) return;
  const done = {};
  done.due = await dueSoon(env, sql).catch((e) => { console.error("due-soon failed", e); return 0; });
  done.events = await eventReminders(env, sql).catch((e) => { console.error("event reminders failed", e); return 0; });
  done.metrics = await refreshMetrics(sql).catch((e) => { console.error("goal metrics failed", e); return 0; });
  done.repeats = await repeatBooks(sql).catch((e) => { console.error("repeating books entries failed", e); return 0; });
  await sql`DELETE FROM biz_event_reminders WHERE occ < now() - interval '30 days'`.catch(() => {});
  return done;
}

// Books entries set to repeat every month: once the same day next month arrives, the repeat moves to a new copy on that day.
// One statement claims the old entry and writes the copy, so running twice never doubles an entry. A long gap catches up one month per run.
export async function repeatBooks(sql) {
  const r = await sql`WITH due AS (
      UPDATE biz_expenses SET repeat_monthly = false
       WHERE id IN (SELECT id FROM biz_expenses WHERE repeat_monthly AND (day + interval '1 month')::date <= current_date ORDER BY id LIMIT 200)
         AND repeat_monthly RETURNING *)
    INSERT INTO biz_expenses (company_id, kind, amount_cents, category, note, day, created_by, created_by_name, repeat_monthly)
    SELECT company_id, kind, amount_cents, category, note, (day + interval '1 month')::date, created_by, created_by_name, true FROM due RETURNING id`;
  return r.length;
}

// A task that is due today or tomorrow (or already late) tells its assignee, once.
export async function dueSoon(env, sql) {
  const claimed = await sql`UPDATE biz_tasks t SET due_notified_at = now()
      WHERE t.id IN (SELECT x.id FROM biz_tasks x JOIN companies c ON c.id = x.company_id AND c.status = 'active' AND c.frozen_at IS NULL
                      WHERE x.status <> 'done' AND x.due IS NOT NULL AND x.due <= current_date + 1 AND x.due_notified_at IS NULL AND x.assignee_xuid IS NOT NULL ORDER BY x.due LIMIT 100)
        AND t.due_notified_at IS NULL AND t.status <> 'done'
      RETURNING t.id, t.company_id, t.title, t.assignee_xuid, t.due::text AS due`;
  const cache = new Map();
  for (const t of claimed) {
    const k = `${t.company_id}:${t.assignee_xuid}`;
    if (!cache.has(k)) { const [c] = await sql`SELECT * FROM companies WHERE id = ${Number(t.company_id)}::bigint`; cache.set(k, c ? capsOf(await permsOf(sql, c, t.assignee_xuid)).team : false); }
    if (!cache.get(k)) continue;   // they don't work here any more
    const late = t.due < todayIso();
    await tell(env, sql, [t.assignee_xuid], late ? "A task is overdue" : "A task is due soon", `${t.title}: ${late ? "was due" : "due"} ${t.due === todayIso() ? "today" : t.due}`, `bztaskdue-${t.id}`, link(t.company_id));
  }
  return claimed.length;
}

// 15 minutes before an event starts, the team gets a reminder (once per occurrence).
export async function eventReminders(env, sql, nowMs = Date.now()) {
  const winEnd = nowMs + 15 * 60_000;
  const evs = await sql`SELECT e.*, c.name AS company_name FROM biz_events e JOIN companies c ON c.id = e.company_id AND c.status = 'active' AND c.frozen_at IS NULL
                         WHERE e.all_day = false AND e.starts_at <= ${new Date(winEnd).toISOString()}::timestamptz
                           AND ((e.recur = 'none' AND e.starts_at > ${new Date(nowMs).toISOString()}::timestamptz) OR (e.recur <> 'none' AND (e.recur_until IS NULL OR e.recur_until >= ${new Date(nowMs).toISOString().slice(0, 10)}::date)))
                         ORDER BY e.starts_at LIMIT 500`;
  let sent = 0;
  for (const e of evs) {
    for (const t of occurrences(evObj(e), nowMs + 1, winEnd + 1)) {
      if (t <= nowMs || t > winEnd) continue;
      const claim = await sql`INSERT INTO biz_event_reminders (event_id, occ) VALUES (${Number(e.id)}::bigint, ${new Date(t).toISOString()}::timestamptz) ON CONFLICT DO NOTHING RETURNING event_id`;
      if (!claim.length) continue;
      const [c] = await sql`SELECT * FROM companies WHERE id = ${Number(e.company_id)}::bigint`;
      const team = await teamMembers(sql, c);
      const no = await sql`SELECT xuid FROM biz_event_rsvp WHERE event_id = ${Number(e.id)}::bigint AND occ = ${occDay(t)}::text AND answer = 'no'`;
      const skip = new Set(no.map((r) => r.xuid));
      const mins = Math.max(1, Math.round((t - nowMs) / 60_000));
      await tell(env, sql, team.map((m) => m.xuid).filter((x) => !skip.has(x)).slice(0, 60), `Starting soon at ${e.company_name}`, `${e.title} starts in about ${mins} minute${mins === 1 ? "" : "s"}.`, `bzevent-${e.id}-${occDay(t)}`, link(e.company_id));
      sent++;
    }
  }
  return sent;
}

// =====================================================================================================================
export const routes = [
  ["GET", "/api/biz/tools/:id", bootstrap],
  ["GET", "/api/biz/tools/:id/summary", summary],
  ["GET", "/api/biz/tools/:id/tasks", tasksList],
  ["POST", "/api/biz/tools/:id/tasks", taskCreate],
  ["GET", "/api/biz/tools/:id/tasks/:tid", taskGet],
  ["POST", "/api/biz/tools/:id/tasks/:tid/update", taskUpdate],
  ["POST", "/api/biz/tools/:id/tasks/:tid/move", taskMove],
  ["POST", "/api/biz/tools/:id/tasks/:tid/delete", taskDelete],
  ["POST", "/api/biz/tools/:id/tasks/:tid/comments", taskComment],
  ["POST", "/api/biz/tools/:id/tasks/:tid/comments/:cid/delete", taskCommentDelete],
  ["GET", "/api/biz/tools/:id/goals", goalsList],
  ["POST", "/api/biz/tools/:id/goals", goalCreate],
  ["POST", "/api/biz/tools/:id/goals/:gid/update", goalUpdate],
  ["POST", "/api/biz/tools/:id/goals/:gid/delete", goalDelete],
  ["POST", "/api/biz/tools/:id/goals/:gid/results", krAdd],
  ["POST", "/api/biz/tools/:id/goals/:gid/results/:kid/update", krUpdate],
  ["POST", "/api/biz/tools/:id/goals/:gid/results/:kid/delete", krDelete],
  ["POST", "/api/biz/tools/:id/goals/:gid/results/:kid/progress", krProgress],
  ["GET", "/api/biz/tools/:id/notes", notesList],
  ["POST", "/api/biz/tools/:id/notes", noteCreate],
  ["GET", "/api/biz/tools/:id/notes/:nid", noteGet],
  ["POST", "/api/biz/tools/:id/notes/:nid/update", noteUpdate],
  ["POST", "/api/biz/tools/:id/notes/:nid/delete", noteDelete],
  ["POST", "/api/biz/tools/:id/notes/:nid/restore", noteRestore],
  ["POST", "/api/biz/tools/:id/folders", folderCreate],
  ["POST", "/api/biz/tools/:id/folders/:fid/rename", folderRename],
  ["POST", "/api/biz/tools/:id/folders/:fid/delete", folderDelete],
  ["GET", "/api/biz/tools/:id/calendar", calendarView],
  ["POST", "/api/biz/tools/:id/events", eventCreate],
  ["POST", "/api/biz/tools/:id/events/:eid/update", eventUpdate],
  ["POST", "/api/biz/tools/:id/events/:eid/delete", eventDelete],
  ["POST", "/api/biz/tools/:id/events/:eid/rsvp", eventRsvp],
  ["GET", "/api/biz/tools/:id/events/:eid/who", eventWho],
  ["GET", "/api/biz/tools/:id/crm", crmList],
  ["GET", "/api/biz/tools/:id/crm/lookup", crmLookup],
  ["POST", "/api/biz/tools/:id/crm", crmCreate],
  ["GET", "/api/biz/tools/:id/crm/:cid", crmGet],
  ["POST", "/api/biz/tools/:id/crm/:cid/update", crmUpdate],
  ["POST", "/api/biz/tools/:id/crm/:cid/delete", crmDelete],
  ["POST", "/api/biz/tools/:id/crm/:cid/notes", crmNote],
  ["POST", "/api/biz/tools/:id/crm/:cid/notes/:nid/delete", crmNoteDelete],
  ["GET", "/api/biz/tools/:id/expenses", expensesView],
  ["GET", "/api/biz/tools/:id/expenses/export", expensesExport],
  ["POST", "/api/biz/tools/:id/expenses", expenseAdd],
  ["POST", "/api/biz/tools/:id/expenses/:eid/update", expenseUpdate],
  ["POST", "/api/biz/tools/:id/expenses/:eid/delete", expenseDelete],
  ["POST", "/api/biz/tools/:id/budgets", budgetSet],
  ["GET", "/api/biz/tools/:id/announcements", announcementsList],
  ["POST", "/api/biz/tools/:id/announcements", announcementPost],
  ["POST", "/api/biz/tools/:id/announcements/read", announcementsRead],
  ["POST", "/api/biz/tools/:id/announcements/:aid/pin", announcementPin],
  ["POST", "/api/biz/tools/:id/announcements/:aid/delete", announcementDelete],
  ["POST", "/api/biz/tools/:id/announcements/:aid/ack", announcementAck],
  ["GET", "/api/biz/tools/:id/activity", activityFeed],
];
