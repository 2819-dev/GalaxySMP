// Malls, job roles and permits in Galaxy Business (public/js/mall-math.js, biz-roles.js, industry-math.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextLabels, unusedRent, floorName } from "../public/js/mall-math.js";
import { JOB_ROLES, ROLE_PERMS, PERMS, CUSTOM_PERMS, permsFor } from "../public/js/biz-roles.js";
import { PERMITS, REGISTER_PERMITS } from "../public/js/industry-math.js";

test("a row of stores gets its numbers", () => {
  assert.deepEqual(nextLabels("A1", 3), ["A1", "A2", "A3"]);
  assert.deepEqual(nextLabels("099", 2), ["099", "100"]);
  assert.deepEqual(nextLabels("Kiosk", 2), ["Kiosk 1", "Kiosk 2"]);
  assert.deepEqual(nextLabels("Kiosk", 1), ["Kiosk"]);
  assert.equal(floorName(0), "Ground floor");
  assert.equal(floorName(-1), "Basement 1");
});

test("only unused days of rent are paid back, never more than a week", () => {
  const now = Date.now();
  assert.equal(unusedRent(7000, new Date(now + 2 * 864e5), now), 2000);
  assert.equal(unusedRent(7000, new Date(now + 30 * 864e5), now), 7000);
  assert.equal(unusedRent(7000, new Date(now - 1000), now), 0);
  assert.equal(unusedRent(7000, null, now), 0);
});

test("every role has a list of known permissions, and none can hand out roles", () => {
  for (const k of Object.keys(JOB_ROLES)) {
    assert.ok(Array.isArray(ROLE_PERMS[k]) && ROLE_PERMS[k].every((p) => PERMS[p]), k);
    assert.ok(!ROLE_PERMS[k].includes("roles"), k);
  }
  assert.ok(!CUSTOM_PERMS.includes("roles"));
});

test("a company's own role gives what was ticked, and a removed one gives nothing", () => {
  assert.deepEqual([...permsFor("employee", "c5", ["mallops"])], ["mallops"]);
  assert.equal([...permsFor("employee", "c5", null)].length, 0);
  assert.equal([...permsFor("employee", "c5", ["roles"])].includes("roles"), false);
});

test("the permits that allow a Cash Register in public", () => {
  assert.deepEqual([...REGISTER_PERMITS].sort(), ["market", "popup", "vendor"]);
  assert.ok(REGISTER_PERMITS.every((k) => PERMITS[k]));
});
