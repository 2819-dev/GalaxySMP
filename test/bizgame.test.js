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

test("the phone's Community and Camera apps can be reached from the game, nothing else of the chat", () => {
  assert.ok(allowed("GET", "/api/phone/community"));
  assert.ok(allowed("GET", "/api/phone/community/3"));
  assert.ok(allowed("POST", "/api/phone/community/3/send"));
  assert.ok(allowed("POST", "/api/phone/photo"));
  assert.ok(!allowed("POST", "/api/phone/community/3"));
  assert.ok(!allowed("POST", "/api/messages/3/delete"));
  assert.ok(!allowed("GET", "/api/chat/bootstrap"));
});

test("a request from a browser is never taken for the game's (Camera photos are game-only)", async () => {
  const { fromGame } = await import("../src/routes/bizgame.js");
  assert.equal(fromGame(new Request("https://galaxymc.us/api/phone/photo", { method: "POST" })), false);
});

test("Logo Signs can read designs and their pictures, but never change or delete a design", () => {
  assert.ok(allowed("GET", "/api/biz/designs"));
  assert.ok(allowed("GET", "/api/biz/designs/abcdefghijklmnopqrstuvwx/game"));
  assert.ok(allowed("GET", "/api/biz/designs/net-galaxy-bank/game"));
  assert.ok(!allowed("POST", "/api/biz/designs"));
  assert.ok(!allowed("POST", "/api/biz/designs/3/delete"));
  assert.ok(!allowed("GET", "/api/biz/designs/../../admin/users/game"));
});
