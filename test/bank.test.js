// Galaxy Bank rules (public/js/bank-math.js): the numbers the #Bank page shows are the numbers the server uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creditScore, band, loanQuote, bizLoanMax, dueByNow, cardAvailable, cardMinimum, savingsDaily, plotTax, plotArea, SCORE_MIN, SCORE_MAX, EVENT_POINTS } from "../public/js/bank-math.js";
import { allowed } from "../src/routes/bizgame.js";

test("everyone starts at 600, and the score stays between 300 and 850", () => {
  assert.equal(creditScore().score, 600);
  assert.equal(band(600).name, "Fair");
  const great = creditScore({ ageDays: 400, events: Array.from({ length: 20 }, () => ({ points: EVENT_POINTS.loan_paid, daysAgo: 1 })) });
  assert.equal(great.score, SCORE_MAX);
  const awful = creditScore({ events: Array.from({ length: 10 }, () => ({ points: EVENT_POINTS.default, daysAgo: 0 })), taxOverdue: 1 });
  assert.equal(awful.score, SCORE_MIN);
});

test("old events fade, card use and overdue tax count", () => {
  const fresh = creditScore({ events: [{ points: -120, daysAgo: 0 }] }).score;
  const old = creditScore({ events: [{ points: -120, daysAgo: 300 }] }).score;
  assert.ok(old > fresh);
  assert.equal(creditScore({ events: [{ points: -120, daysAgo: 400 }] }).score, 600);
  assert.ok(creditScore({ cardOwed: 9000, cardLimit: 10000 }).score < creditScore({ cardOwed: 500, cardLimit: 10000 }).score);
  assert.equal(creditScore({ taxOverdue: 2 }).score, 560);
});

test("loan quotes", () => {
  const q = loanQuote(100_000, 7, 700);
  assert.deepEqual([q.interest, q.total, q.daily], [7_000, 107_000, 15_286]);
  assert.equal(loanQuote(100_000, 28, 700).interest, 14_000);
  assert.equal(dueByNow(107_000, 7, 0.5), 0);
  assert.equal(dueByNow(107_000, 7, 3.2), 15_286 * 3);
  assert.equal(dueByNow(107_000, 7, 9), 107_000);
  assert.equal(bizLoanMax(700, 1_000_000), 1_500_000 * 2 + 500_000);
});

test("the card, savings and property tax", () => {
  assert.equal(cardAvailable(5_000, 10_000, 4_000), 11_000);
  assert.equal(cardAvailable(-1, 10_000, 12_000), 0);
  assert.equal(cardMinimum(50_000), 5_000);
  assert.equal(cardMinimum(500), 500);
  assert.equal(savingsDaily(700_000, 50), 500);
  assert.equal(savingsDaily(10_000_000, 50), savingsDaily(2_000_000, 50));
  assert.equal(plotArea({ x1: 0, z1: 0, x2: 63, z2: 63 }), 4096);
  assert.equal(plotTax(4096), (4096 - 1024) * 10);
  assert.equal(plotTax(900), 0);
});

test("the game can reach the bank pages it needs, and only those", () => {
  assert.ok(allowed("GET", "/api/bank"));
  assert.ok(allowed("POST", "/api/bank/deposit"));
  assert.ok(allowed("POST", "/api/bank/card/pay"));
  assert.ok(allowed("POST", "/api/bank/loans/3/pay"));
  assert.ok(allowed("POST", "/api/bank/company/7/move"));
  assert.ok(allowed("POST", "/api/bank/contracts/5/accept"));
  assert.ok(!allowed("POST", "/api/bank/admin/settings"));
  assert.ok(!allowed("POST", "/api/bank/contracts/5/decide"));
  assert.ok(!allowed("POST", "/api/bank/company/7/profit-share"));
  assert.ok(!allowed("POST", "/api/plugin/bank/deposits"));
});
