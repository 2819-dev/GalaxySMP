import { test } from "node:test";
import assert from "node:assert/strict";
import { mask, logSummary, buildReport } from "../src/lib/serverreport.js";

test("addresses, ids, emails and secrets are masked", () => {
  const m = mask("Kid (203.0.113.9:5531) 2607:5300:205:200::db2a xuid 2535410794704100 a@b.com token=abcd1234 password: hunter22 Bearer abcdefgh");
  for (const s of ["203.0", "2607", "db2a", "25354", "a@b", "abcd1234", "hunter22", "abcdefgh"]) assert.ok(!m.includes(s), `${s} in ${m}`);
  assert.equal(mask("slow tick 23:17:20 in economy.py line 40"), "slow tick 23:17:20 in economy.py line 40");
  assert.equal(mask("endstone_galaxylink-2.195.0-py3-none-any.whl"), "endstone_galaxylink-2.195.0-py3-none-any.whl");
});

test("chat stays out; errors with their traceback and starts stay in", () => {
  const p = (l, t) => `[2026-12-25 01:00:00.1 ${l}] ${t}`;
  const r = logSummary([[1, 1, p("ERROR", "old problem")], [2, 2, "Started galaxysmp.service - GalaxySMP."], [3, 3, p("INFO", "[Server] Server started.")],
    [4, 4, p("INFO", "<Kid> my address is Main Street, version 2.0 enabled")], [5, 5, p("INFO", "Player connected: Kid, xuid: 1")],
    [6, 6, p("ERROR", "[GalaxyLink] boom")], [7, 7, "Traceback (most recent call last):"], [8, 8, '  File "x.py", line 1'], [9, 9, p("INFO", "<Kid> hi")], [10, 10, "loose line"]]);
  const all = r.lines.map((l) => l.text).join("\n");
  assert.ok(!/Kid|loose/.test(all), all);
  assert.ok(/Server started/.test(all) && /boom/.test(all) && /x\.py/.test(all));
  assert.equal(r.lastStart, 2);
  assert.equal(r.errorsSinceStart, 2);
});

test("output that can hold passwords or codes is left out", () => {
  const r = buildReport({}, { lines: [], status: { version: 2 }, jobs: [{ kind: "tools", title: "t", state: "done", lines: ["login owner / Sup3r"] }, { kind: "check", title: "c", state: "done", lines: ["economy.db : ok"] }] });
  assert.deepEqual(r.jobs.map((j) => j.lines), [[], ["economy.db : ok"]]);
});
