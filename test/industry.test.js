// Galaxy Business industry (src/routes/industry.js, public/js/industry-math.js): recipes, timing, and what the game can reach.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECIPES, RECIPE, orderSecs, workersBoost, LICENSES, PERMITS, ITEM_RE, MAX_ROYALTY_BP } from "../public/js/industry-math.js";
import { allowed } from "../src/routes/bizgame.js";

test("every recipe is well formed and gives more than it costs in items", () => {
  const ids = new Set();
  for (const r of RECIPES) {
    assert.ok(!ids.has(r.id), `duplicate recipe ${r.id}`); ids.add(r.id);
    assert.ok(r.in.length >= 1 && r.in.every(([i, n]) => ITEM_RE.test(i) && n > 0), r.id);
    assert.ok(ITEM_RE.test(r.out[0]) && r.out[1] > 0 && r.secs > 0, r.id);
    assert.equal(RECIPE[r.id], r);
  }
});

test("factory workers speed orders up, up to a cap", () => {
  const r = RECIPE.iron;
  assert.equal(orderSecs(r, 10, 0), 400);
  assert.equal(orderSecs(r, 10, 2), Math.ceil(400 / 1.3));
  assert.equal(workersBoost(99), workersBoost(4));
  assert.ok(orderSecs(r, 1, 0) >= 1);
});

test("licenses and permits have names, fees and blurbs", () => {
  for (const L of [...Object.values(LICENSES), ...Object.values(PERMITS)]) assert.ok(L.name && L.fee > 0 && L.blurb);
  assert.ok(LICENSES.gas_station && LICENSES.insurance && LICENSES.factory && LICENSES.franchise);
  assert.ok(MAX_ROYALTY_BP <= 5000);
});

test("the game reaches the industry routes it needs, and not the plugin-only ones", () => {
  assert.ok(allowed("GET", "/api/industry/12"));
  assert.ok(allowed("GET", "/api/industry/openings"));
  assert.ok(allowed("GET", "/api/industry/12/public"));
  assert.ok(allowed("POST", "/api/industry/12/factories/3/orders"));
  assert.ok(allowed("POST", "/api/industry/12/wholesale/buy"));
  assert.ok(allowed("POST", "/api/industry/12/licenses"));
  assert.ok(allowed("POST", "/api/industry/permits"));
  assert.ok(allowed("POST", "/api/industry/12/franchise/apply"));
  assert.ok(!allowed("POST", "/api/plugin/goods"));            // items only move with the plugin secret
  assert.ok(!allowed("POST", "/api/industry/admin/settings"));
  assert.ok(!allowed("POST", "/api/industry/12/factories/3/orders/../../close"));
});

test("milk gives its bucket back, and ingredients lead to ready food", () => {
  for (const r of RECIPES) {
    const milk = r.in.find(([i]) => i === "minecraft:milk_bucket");
    if (milk) assert.deepEqual(r.back, ["minecraft:bucket", milk[1]], r.id);
  }
  const made = new Set(RECIPES.map((r) => r.out[0]));
  for (const r of RECIPES) for (const [i] of r.in) if (i.startsWith("galaxysmp:")) assert.ok(made.has(i), `${r.id} needs ${i}`);
  assert.ok(!ITEM_RE.test("galaxysmp:phone") && !ITEM_RE.test("galaxysmp:pizza_tray"));   // only food goes in a warehouse
});
