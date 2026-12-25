import { test } from "node:test";
import assert from "node:assert/strict";
import { dueAt } from "../src/lib/schedules.js";

const base = { days: [0, 1, 2, 3, 4, 5, 6], times: ["05:00"], changed_at: "2026-01-01T00:00:00Z", last_at: null };
const at = (s) => Date.parse(s);

test("a schedule is due once, in New York time, also after the clocks change", () => {
  assert.equal(dueAt(base, at("2026-12-25T10:00:20Z")), at("2026-12-25T10:00:00Z"));        // 5 AM in winter
  assert.equal(dueAt(base, at("2026-07-01T09:05:10Z")), at("2026-07-01T09:00:00Z"));        // 5 AM in summer, one look late
  assert.equal(dueAt(base, at("2026-12-25T09:59:59Z")), null);
  assert.equal(dueAt(base, at("2026-12-25T10:10:00Z")), null);
  assert.equal(dueAt({ ...base, last_at: "2026-12-25T10:00:00Z" }, at("2026-12-25T10:05:00Z")), null);
});
test("the day is the day it was planned for, and a new schedule doesn't run for a time that already passed", () => {
  const s = { ...base, days: [4], times: ["23:58"] };                                        // Thursday
  assert.equal(dueAt(s, at("2026-12-25T05:00:30Z")), at("2026-12-25T04:58:00Z"));           // looked at just after midnight on Friday
  assert.equal(dueAt({ ...s, days: [5] }, at("2026-12-25T05:00:30Z")), null);
  assert.equal(dueAt({ ...base, changed_at: "2026-12-25T10:02:00Z" }, at("2026-12-25T10:05:00Z")), null);
});
