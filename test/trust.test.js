import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, TRUST, assertMayDm, assertMayRequest } from "../src/lib/trust.js";

const good = { playtimeS: 4 * 3600, ageHours: 48, plan: null, banned: false, mutedNow: false, recentAction: false, staff: false, owner: false };

test("a brand-new account is Level 1 and is told what to do next", () => {
  const t = evaluate({ playtimeS: 0, ageHours: 0 });
  assert.equal(t.level, 1);
  assert.equal(t.name, "New");
  assert.match(t.next, /play 3 more hours/);
  assert.match(t.next, /wait 24 more hours/);
});

test("enough play time, age and a clean record makes a Member", () => {
  const t = evaluate(good);
  assert.equal(t.level, 2);
  assert.equal(t.via, "earned");
});

test("each rule matters on its own", () => {
  assert.equal(evaluate({ ...good, playtimeS: 2.9 * 3600 }).level, 1);
  assert.equal(evaluate({ ...good, ageHours: 23 }).level, 1);
  assert.equal(evaluate({ ...good, recentAction: true }).level, 1);
  assert.equal(evaluate({ ...good, mutedNow: true }).level, 1);
  assert.equal(evaluate({ ...good, banned: true }).level, 1);
});

test("staff, owner and paying members are always Level 2", () => {
  const fresh = { playtimeS: 0, ageHours: 0 };
  assert.equal(evaluate({ ...fresh, staff: true }).via, "staff");
  assert.equal(evaluate({ ...fresh, owner: true }).level, 2);
  assert.equal(evaluate({ ...fresh, plan: "plus" }).via, "plan");
  assert.equal(evaluate({ ...fresh, plan: "pro" }).level, 2);
});

test("progress numbers are rounded for display", () => {
  const t = evaluate({ ...good, playtimeS: 5400, ageHours: 30 });
  assert.equal(t.hours.have, 1.5);
  assert.equal(t.hours.need, TRUST.hours);
  assert.equal(t.hours.ok, false);
  assert.equal(t.age.ok, true);
});

// A tiny fake `sql` tag that answers by looking at the query text.
function fakeSql({ user, friend = false, theyWrote = false, staffTarget = false, pending = 0, perms = {} } = {}) {
  const calls = [];
  const sql = async (strings) => {
    const q = strings.join("?");
    calls.push(q);
    if (/FROM users u LEFT JOIN players/.test(q)) return [{ id: 1, created_at: new Date(Date.now() - user.ageHours * 3600e3), banned: false, muted_until: null, xuid: "x", playtime_s: user.playtimeS, plan: null }];
    if (/FROM audit_log/.test(q) || /FROM game_punishments/.test(q)) return [];
    if (/FROM friends WHERE a =/.test(q)) return friend ? [{ x: 1 }] : [];
    if (/FROM dm_threads/.test(q)) return theyWrote ? [{ x: 1 }] : [];
    if (/count\(\*\)::int AS n FROM friends/.test(q)) return [{ n: pending }];
    return [];
  };
  sql.calls = calls;
  return sql;
}
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const envFor = () => ({});

test("Level 1 cannot start a DM with a stranger, but may DM friends and reply", async (t) => {
  // permsOfUser needs a database; the fake returns nothing, so nobody is staff here.
  const user = { ageHours: 1, playtimeS: 60 };
  await assert.rejects(() => assertMayDm(envFor(), fakeSql({ user }), { id: 1 }, { id: 2 }, HttpError), (e) => e.status === 403 && /Account > Privacy/.test(e.message));
  await assertMayDm(envFor(), fakeSql({ user, friend: true }), { id: 1 }, { id: 2 }, HttpError);
  await assertMayDm(envFor(), fakeSql({ user, theyWrote: true }), { id: 1 }, { id: 2 }, HttpError);
});

test("a Member can DM anyone", async () => {
  await assertMayDm(envFor(), fakeSql({ user: { ageHours: 100, playtimeS: 5 * 3600 } }), { id: 1 }, { id: 2 }, HttpError);
});

test("Level 1 is limited to 5 pending friend requests", async () => {
  const user = { ageHours: 1, playtimeS: 0 };
  await assertMayRequest(envFor(), fakeSql({ user, pending: 4 }), { id: 1 }, HttpError);
  await assert.rejects(() => assertMayRequest(envFor(), fakeSql({ user, pending: 5 }), { id: 1 }, HttpError), (e) => e.status === 429);
  await assertMayRequest(envFor(), fakeSql({ user: { ageHours: 100, playtimeS: 5 * 3600 }, pending: 50 }), { id: 1 }, HttpError);
});
