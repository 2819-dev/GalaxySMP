// Build jobs for construction companies (src/routes/construction.js, public/js/build-math.js): stages, and what the game can reach.
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitPrice, stagesProblem, MAX_STAGES, BUILD_MIN, STAGE_IDEAS } from "../public/js/build-math.js";
import { allowed } from "../src/routes/bizgame.js";

test("a price split over stages always adds up", () => {
  for (const cents of [BUILD_MIN, 5_001, 99_999, 165_000, 100_000_000]) {
    for (let n = 1; n <= MAX_STAGES; n++) {
      const parts = splitPrice(cents, n);
      assert.equal(parts.length, n);
      assert.equal(parts.reduce((a, b) => a + b, 0), cents);
      assert.equal(stagesProblem(parts.map((c, i) => ({ name: `Stage ${i + 1}`, cents: c })), cents), "");
    }
  }
});

test("bad stages are refused with a reason", () => {
  const ok = STAGE_IDEAS.map((name) => ({ name, cents: 1000 }));
  assert.equal(stagesProblem(ok, 3000), "");
  assert.match(stagesProblem(ok, 3001), /add up/);
  assert.match(stagesProblem([], 0), /at least one/);
  assert.match(stagesProblem([{ name: "x", cents: 3000 }], 3000), /name/);
  assert.match(stagesProblem([{ name: "Roof", cents: 100 }], 100), /at least \$5/);
  assert.match(stagesProblem([{ name: "Roof", cents: -500 }, { name: "Wall", cents: 1500 }], 1000), /at least/);
  assert.match(stagesProblem(Array(MAX_STAGES + 1).fill({ name: "Roof", cents: 1000 }), 7000), /up to/);
});

test("the game can use build jobs, but not decide a dispute", () => {
  assert.ok(allowed("GET", "/api/build") && allowed("GET", "/api/build?lite=1") && allowed("GET", "/api/build/12"));
  for (const p of ["", "/12/cancel", "/12/plans", "/12/extend", "/12/end", "/12/leave", "/12/problem", "/12/plans/3/approve", "/12/plans/3/changes", "/12/plans/3/decline", "/12/plans/3/withdraw"])
    assert.ok(allowed("POST", `/api/build${p}`), p);
  assert.ok(allowed("POST", "/api/bank/contracts/5/submit") && allowed("POST", "/api/bank/contracts/5/review"));
  assert.ok(!allowed("POST", "/api/bank/contracts/5/decide") && !allowed("GET", "/api/build?x=1") && !allowed("POST", "/api/build/12/plans/3"));
});
