// Malls, job roles and permits in Galaxy Business (public/js/mall-math.js, biz-roles.js, industry-math.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { storeNumbers, levelsOf, unusedRent, floorName } from "../public/js/mall-math.js";
import { JOB_ROLES, ROLE_PERMS, PERMS, CUSTOM_PERMS, permsFor } from "../public/js/biz-roles.js";
import { INDUSTRIES } from "../public/js/stock-math.js";
import { PERMITS, REGISTER_PERMITS, LICENSES, INDUSTRY_TOOLS } from "../public/js/industry-math.js";

test("stores are numbered by building and level, skipping numbers in use", () => {
  assert.deepEqual(storeNumbers("B2", 3, 3), ["B2-301", "B2-302", "B2-303"]);
  assert.deepEqual(storeNumbers("B2", 3, 2, ["b2-301"]), ["B2-302", "B2-303"]);
  assert.deepEqual(storeNumbers("B1", -1, 1), ["B1-L101"]);
  assert.deepEqual(levelsOf({ levels: 3, basements: 1 }), [-1, 1, 2, 3]);
  assert.equal(floorName(3), "Level 3");
  assert.equal(floorName(-1), "Basement 1");
});

test("every industry with tools exists, and its license and tabs are real", () => {
  const keys = INDUSTRIES.map(([k]) => k);
  for (const [k, T] of Object.entries(INDUSTRY_TOOLS)) {
    assert.ok(keys.includes(k), k);
    assert.ok(!T.license || LICENSES[T.license], k);
    assert.ok(T.title && T.tools.length && T.tools.every((t) => t[0] && t[1] && t[2]), k);
  }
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
