import { test } from "node:test";
import assert from "node:assert/strict";
import { lockPage } from "../src/lib/lockdown.js";

test("lock page escapes the owner's text", () => {
  const html = lockPage({ title: `<script>alert(1)</script>`, message: `a "quote" & <b>bold</b>\nline two` });
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("line two") && html.includes("<br>"));
});

test("lock page has no inline scripts (the page's CSP only allows our own files)", () => {
  const html = lockPage({ title: "t", message: "m", launchAt: "2030-01-01T00:00:00Z" });
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(scripts.length >= 1);
  for (const tag of scripts) assert.match(tag, /\ssrc="\/js\/[a-z-]+\.js"/);
  assert.ok(!/\son\w+\s*=/.test(html), "no inline event handlers");
});

test("countdown only appears for a real date", () => {
  assert.ok(lockPage({ title: "t", message: "m", launchAt: "2030-05-06T07:08:09Z" }).includes('data-launch="2030-05-06T07:08:09.000Z"'));
  for (const bad of [undefined, "", "soon", "<img src=x>", "2030-99-99"]) {
    const html = lockPage({ title: "t", message: "m", launchAt: bad });
    assert.ok(!html.includes("data-launch"), `no countdown for ${JSON.stringify(bad)}`);
    assert.ok(!html.includes("<img src=x>"));
  }
});

test("lock page keeps its owner sign-in link and a default title", () => {
  const html = lockPage({});
  assert.ok(html.includes("/community?owner"));
  assert.ok(html.includes("GalaxySMP is closed right now"));
});
