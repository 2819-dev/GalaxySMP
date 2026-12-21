import test from "node:test";
import assert from "node:assert/strict";
import { roundRobin, standings } from "../src/lib/funmath.js";
import { ranking } from "../src/lib/funmath.js";

test("round robin: every pair meets once per leg, nobody plays twice in a round", () => {
  for (const n of [2, 3, 4, 5, 8, 9]) {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    for (const legs of [1, 2]) {
      const plan = roundRobin(ids, legs);
      assert.equal(plan.length, (n * (n - 1)) / 2 * legs);
      const pairs = new Map();
      const perRound = new Map();
      for (const m of plan) {
        assert.notEqual(m.home, m.away);
        const k = [m.home, m.away].sort().join("-");
        pairs.set(k, (pairs.get(k) || 0) + 1);
        const r = perRound.get(m.round) || new Set();
        assert.ok(!r.has(m.home) && !r.has(m.away), `team twice in round ${m.round}`);
        r.add(m.home); r.add(m.away);
        perRound.set(m.round, r);
      }
      assert.equal(pairs.size, (n * (n - 1)) / 2);
      for (const v of pairs.values()) assert.equal(v, legs);
    }
  }
  assert.deepEqual(roundRobin([1]), []);
});

test("second leg swaps home and away", () => {
  const plan = roundRobin([1, 2], 2);
  assert.deepEqual(plan.map((m) => [m.home, m.away]).sort(), [[1, 2], [2, 1]]);
});

test("standings: 3 points a win, 1 a draw, then score difference", () => {
  const teams = [{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C" }];
  const m = (h, a, hs, as, status = "final") => ({ home_id: h, away_id: a, home_score: hs, away_score: as, status });
  const t = standings(teams, [m(1, 2, 3, 1), m(2, 3, 2, 2), m(3, 1, 5, 0), m(1, 3, 9, 9, "reported")]);
  assert.deepEqual(t.map((r) => [r.name, r.points, r.diff]), [["C", 4, 5], ["A", 3, -3], ["B", 1, -2]]);
  assert.equal(t[0].place, 1);
  assert.equal(t.find((r) => r.name === "A").played, 2);
});

test("fishing ranking: best catch per player, heaviest first, earlier wins ties", () => {
  const c = (xuid, w, at) => ({ xuid, name: xuid, fish: "cod", length_cm: 50, weight_g: w, caught_at: at });
  const r = ranking([c("a", 900, "2026-01-01T00:01:00Z"), c("b", 1200, "2026-01-01T00:02:00Z"), c("a", 1200, "2026-01-01T00:03:00Z"), c("c", 100, "2026-01-01T00:00:00Z")]);
  assert.deepEqual(r.map((x) => [x.xuid, x.weight, x.place, x.catches]), [["b", 1200, 1, 1], ["a", 1200, 2, 2], ["c", 100, 3, 1]]);
});
