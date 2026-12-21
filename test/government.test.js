// The government's rules (public/js/gov-math.js) and what the game may ask for (src/routes/bizgame.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENCY_KINDS, KIND_KEYS, MIN_VOTES, SALES_TAX_MAX_BP, MAX_SERVICE_FEE, votePassed, salesTax, docNumber } from "../public/js/gov-math.js";

test("a law needs enough votes and more yes than no", () => {
  assert.equal(votePassed(MIN_VOTES, 0), true);
  assert.equal(votePassed(MIN_VOTES - 1, 0), false);
  assert.equal(votePassed(2, 2), false);
  assert.equal(votePassed(2, 5), false);
});

test("sales tax rounds down and never goes over the limit", () => {
  assert.equal(salesTax(10_000, 500), 500);
  assert.equal(salesTax(19, 500), 0);
  assert.equal(salesTax(10_000, 0), 0);
  assert.equal(salesTax(10_000, 99_999), (10_000 * SALES_TAX_MAX_BP) / 10_000);
  assert.equal(salesTax(-5, 500), 0);
  assert.equal(salesTax(10_000, "x"), 0);
});

test("every kind of agency can be opened as it is", () => {
  const codes = KIND_KEYS.map((k) => AGENCY_KINDS[k].code).filter(Boolean);
  assert.equal(new Set(codes).size, codes.length);
  for (const k of KIND_KEYS) {
    const a = AGENCY_KINDS[k];
    assert.ok(a.name && a.example.length <= 40 && a.about.length <= 200, k);
    if (k !== "custom") assert.match(a.code, /^[A-Z]{3,5}$/, k);
    for (const [name, about, fee, days] of a.services) assert.ok(name.length <= 40 && about.length <= 200 && fee >= 0 && fee <= MAX_SERVICE_FEE && days >= 0 && days <= 365, `${k}: ${name}`);
  }
});

test("paper numbers", () => assert.equal(docNumber("DMV", 12), "DMV-00012"));
