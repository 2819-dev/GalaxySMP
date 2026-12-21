import { test } from "node:test";
import assert from "node:assert/strict";
import { allowed } from "../src/routes/bizgame.js";

test("the game can only reach the Business routes it needs", () => {
  assert.ok(allowed("GET", "/api/stocks"));
  assert.ok(allowed("POST", "/api/stocks"));
  assert.ok(allowed("GET", "/api/stocks/12/manage"));
  assert.ok(allowed("POST", "/api/stocks/12/payroll"));
  assert.ok(allowed("POST", "/api/stocks/12/employees/remove"));
  assert.ok(allowed("POST", "/api/stocks/12/applications/decide"));
  assert.ok(!allowed("POST", "/api/stocks/12/dissolve"));
  assert.ok(!allowed("POST", "/api/stocks/12/dividend"));
  assert.ok(!allowed("GET", "/api/plugin/biz"));
  assert.ok(!allowed("POST", "/api/stocks/12/payroll/../dissolve"));
  assert.ok(!allowed("GET", "/api/admin/users"));
  assert.ok(!allowed("DELETE", "/api/stocks/12"));
  assert.ok(allowed("POST", "/api/biz/admin/company"));        // staff settings (the route checks the rank)
  assert.ok(!allowed("POST", "/api/biz/admin/freeze"));
});
