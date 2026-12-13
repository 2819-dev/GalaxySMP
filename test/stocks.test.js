// The stock market maths: the pool must stay solvent, nobody can print money, and rounding favours the pool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteBuy, quoteSell, spot, maxBuy, POOL_START, SEED_MIN } from "../public/js/stock-math.js";

test("price starts at seed / pool shares", () => {
  assert.equal(spot(100_000, POOL_START), 250);   // $1,000 seed -> $2.50 a share
});

test("buying raises the price, selling lowers it", () => {
  const b = quoteBuy(100_000, 400, 10);
  assert.ok(b.price > 250 && b.total > b.cost && b.cost > 2500);
  const s = quoteSell(100_000, 400, 10);
  assert.ok(s.price < 250 && s.net < 2500);
});

test("buying then selling the same shares right away always loses money", () => {
  for (const [r, p, k] of [[100_000, 400, 1], [100_000, 400, 100], [SEED_MIN, 400, 7], [5_000_000, 400, 50], [123_457, 333, 13]]) {
    const b = quoteBuy(r, p, k);
    const s = quoteSell(b.reserve, b.pool, k);
    assert.ok(s.net < b.total, `${r}/${p}/${k}: paid ${b.total}, got back ${s.net}`);
  }
});

test("the pool's cash never goes negative and the pool keeps a minimum of shares", () => {
  let r = 100_000, p = 400;
  for (let i = 0; i < 200; i++) { const q = quoteBuy(r, p, maxBuy(p) || 1); if (!q) break; r = q.reserve; p = q.pool; }
  assert.ok(p >= 20 && r > 0);
  for (let i = 0; i < 200; i++) { const q = quoteSell(r, p, 100); r = q.reserve; p = q.pool; assert.ok(r >= 0); }
});

test("a trade has to be a whole number of shares in range", () => {
  assert.equal(quoteBuy(100_000, 400, 0), null);
  assert.equal(quoteBuy(100_000, 400, 101), null);
  assert.equal(quoteBuy(100_000, 25, 6), null);   // would leave fewer than 20 in the pool
  assert.equal(quoteSell(100_000, 400, -1), null);
});

test("the fee splits into the founder's cut and the part that leaves the economy", () => {
  const b = quoteBuy(100_000, 400, 10);
  assert.ok(b.ownerCut <= b.fee && b.ownerCut >= Math.floor(b.cost * 0.01));
});
