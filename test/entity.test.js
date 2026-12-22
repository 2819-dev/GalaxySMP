// The rules for kinds of companies and what they file (public/js/entity-math.js), and what the game may send and ask for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ENTITIES, ENTITY_KEYS, EARLY_DAYS, LATE_DAYS, STOP_DAYS, PERIOD_DAYS, entityLimits, filingState, lateFee, nextDue, incomeTax, filingNumber } from "../public/js/entity-math.js";
import { cleanRecord } from "../src/lib/govrecord.js";
import { ALLOWED } from "../src/routes/bizgame.js";

const DAY = 864e5, now = Date.parse("2026-12-22T12:00:00Z"), days = (n) => new Date(now + n * DAY).toISOString();

test("only a sole proprietorship starts without approval, and bigger kinds cost more", () => {
  assert.deepEqual(ENTITY_KEYS.filter((k) => !ENTITIES[k].approval), ["sole"]);
  assert.ok(ENTITIES.sole.form < ENTITIES.llc.form && ENTITIES.llc.form < ENTITIES.corp.form);
  assert.ok(ENTITIES.sole.report < ENTITIES.llc.report && ENTITIES.llc.report < ENTITIES.corp.report);
});

test("a sole proprietorship's limits are smaller than any plan's, the others keep the plan's", () => {
  const plan = { employees: 25, products: 40, jobs: 5, other: 1 };
  assert.deepEqual(entityLimits("sole", plan), { employees: 2, products: 5, jobs: 1, other: 1 });
  assert.equal(entityLimits("sole", { ...plan, employees: 1 }).employees, 1);
  assert.equal(entityLimits("llc", plan), plan);
  assert.equal(entityLimits(null, plan), plan);
});

test("a filing opens early, then is due, late and stops sales", () => {
  assert.equal(filingState(days(EARLY_DAYS + 1), now), "ok");
  assert.equal(filingState(days(EARLY_DAYS), now), "open");
  assert.equal(filingState(days(-1), now), "due");
  assert.equal(filingState(days(-LATE_DAYS), now), "late");
  assert.equal(filingState(days(-STOP_DAYS), now), "stopped");
  assert.equal(filingState(null, now), "ok");
});

test("late fees and income tax", () => {
  assert.equal(lateFee(7_500, "due"), 0);
  assert.equal(lateFee(7_500, "late"), 1_875);
  assert.equal(lateFee(2_500, "stopped"), 1_000);
  assert.equal(incomeTax(100_000, 0).tax, 0);
  assert.deepEqual(incomeTax(5_000, 9_000), { profit: 0, taxable: 0, tax: 0 });
  assert.deepEqual(incomeTax(350_000, 50_000), { profit: 300_000, taxable: 200_000, tax: 10_000 });
});

test("the next due date is always in the future, and never more than a period away", () => {
  for (const d of [-90, -31, -3, 5]) {
    const at = new Date(nextDue(days(d), now)).getTime();
    assert.ok(at > now && at <= now + (PERIOD_DAYS + EARLY_DAYS) * DAY, String(d));
  }
  assert.match(filingNumber("llc", 12), /^LLC-0*12$/);
});

test("only the listed in-game details of a record are kept", () => {
  const r = cleanRecord({ license: { number: "GS-1", status: "x", issued: 5.7, email: "a" }, cars: [{ id: 1, name: "Sedan", plate: "ABC 123", x: 100, z: 5 }], realName: "nope", fines: [{ id: 1, cents: -5 }] });
  assert.deepEqual(r.license, { number: "GS-1", status: "valid", issued: 5 });
  assert.ok(!("x" in r.cars[0]) && !("realName" in r) && r.fines[0].cents === 0);
});

test("the game can file for a company but not look players up", () => {
  const may = (m, p) => ALLOWED.some(([a, re]) => a === m && re.test(p));
  for (const p of ["/api/government/me", "/api/government/business", "/api/government/business/12"]) assert.ok(may("GET", p), p);
  for (const p of ["/api/government/business/12/report", "/api/government/business/12/tax", "/api/government/filings/3"]) assert.ok(may("POST", p), p);
  assert.ok(!may("GET", "/api/government/records") && !may("POST", "/api/government/records/license"));
});
