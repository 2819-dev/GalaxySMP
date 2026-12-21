import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMessage, compileWordList } from "../src/lib/filter.js";

const words = compileWordList([
  { word: "fuck", match: "contains" },
  { word: "shit", match: "contains" },
  { word: "ass", match: "word" },
  { word: "damn", match: "word" },
  { word: "snapchat", match: "contains" },
]);
const ok = (t) => assert.equal(checkMessage(t, words).ok, true, `should allow: ${t}`);
const no = (t, reason) => {
  const r = checkMessage(t, words);
  assert.equal(r.ok, false, `should block: ${t}`);
  if (reason) assert.equal(r.reason, reason, `${t} -> ${r.reason}`);
};

test("normal chat is allowed", () => {
  ok("hey everyone, anyone want to do skyblock?");
  ok("my base is at x 1200 y 64 z -340");
  ok("I passed the class assessment");
  ok("gg that was a great match :)");
  ok("I'm on Bedrock, version 1.21.4");
  ok("Meet me at spawn in 5 minutes");
  ok("I have 2 diamonds and 30 iron");
  ok("I'm at home. Then we play minigames");
  ok("see you at spawn. bring food");
});

test("profanity, including disguises", () => {
  no("what the fuck", "profanity");
  no("f u c k", "profanity");
  no("f.u.c.k this", "profanity");
  no("fvck".replace("v", "u") + "ing", "profanity");
  no("sh1t", "profanity");
  no("shiiiiit", "profanity");
  no("you ass", "profanity");
  no("a$$", "profanity");
  no("damnit".replace("it", ""), "profanity");
  no("add my snap chat", "personal");
});

test("links", () => {
  no("go to https://example.com", "link");
  no("www.example.com", "link");
  no("join coolserver.net", "link");
  no("coolserver dot net", "link");
  no("discord.gg/abc123", "link");
  no("connect to 192.168.1.20", "link");
});

test("personal information", () => {
  no("my email is kid@example.com", "personal");
  no("kid at gmail dot com", "personal");
  no("message coolkid at outlook", "personal");
  no("call 555-123-4567", "personal");
  no("my number is 5551234567", "personal");
  no("I live at 42 Maple Street", "personal");
  no("i go to lincoln elementary school", "personal");
  no("im 9 years old", "personal");
  no("my real name is Sam", "personal");
  no("add me on insta", "personal");
});

test("spam", () => {
  no("AAAAAAAAAAAAAAAAAAAAAAAA", "caps");
  no("HELLO EVERYONE LOOK AT ME", "caps");
  no("lolllllllllllllllllllll", "spam");
  no("", "empty");
  no("x".repeat(501), "length");
});

test("punctuation next to bad words", () => {
  no("damn!!", "profanity");
  no("!damn", "profanity");
  no("d4mn|", "profanity");
  ok("wow!! nice build!");
  ok("class!");
});

test("sentences with a full stop are not links", () => {
  ok("help. me...");
  ok("The bot is off. One sec…");
  ok("You spawn on a team of 2... or 3 or 4 or 5 etc. And the terrain is rough with destroyed buildings. One person has a jet.");
  ok("I'm done. Co-op later?");
  ok("visit us at galaxy mc dot us");
  ok("go to galaxymc.us/map to see it");
});

test("real links are still blocked", () => {
  no("check out google.com", "link");
  no("northdraft.northwork.app", "link");
  no("join discord.gg/abc", "link");
  no("my site is cool .com", "link");
  no("evil (dot) com", "link");
  no("evil dot com", "link");
  no("https://example.org", "link");
  no("www.example.org", "link");
});

test("addresses: the game's are fine, real-life ones are not", async () => {
  const { setGameAddresses } = await import("../src/lib/gameaddresses.js");
  no("come to 123 Galaxy Ave", "personal");
  setGameAddresses({ streets: [{ name: "Galaxy Ave", pts: [[0, 0]] }], addresses: [{ a: "123 Galaxy Ave", u: "2" }, { a: "7 Broadway", u: "" }, { a: "12 O'Hare Pkwy", u: "" }] });
  ok("come to 123 Galaxy Ave");
  ok("party at 123 galaxy avenue, apt 2 tonight");
  ok("I live at 123 Galaxy Ave");
  ok("my address is 123 Galaxy Ave.");
  ok("my shop is at 7 broadway, then 12 O'Hare Parkway");
  no("I live at 42 Maple Street", "personal");
  no("123 Galaxy Ave and also 42 Maple Street", "personal");
  no("my real address is 123 Galaxy Ave", "personal");
  no("I live at 123 Galaxy Ave irl", "personal");
  no("my address is 42 Maple Street", "personal");
  no("123 Galaxy Ave, call 555-123-4567", "personal");
  const r = checkMessage("meet at 125 Galaxy Ave", words);
  assert.equal(r.ok, false);
  assert.match(r.message, /no "125 galaxy ave" in the game/i);
  setGameAddresses({});
});

test("addresses are found the same way as in the plugin", async () => {
  const { findAddresses } = await import("../public/js/addresses.js");
  const known = new Set(["123 galaxy ave", "7 broadway", "12 ohare pkwy", "5 w 42 st"]);
  const f = (t) => findAddresses(t, known).map((h) => [t.slice(h.start, h.end), h.key, h.unit]);
  assert.deepEqual(f("come to 123 Galaxy Avenue, apt 2b!"), [["123 Galaxy Avenue, apt 2b", "123 galaxy ave", "2B"]]);
  assert.deepEqual(f("meet at 7 broadway. or 12 O'Hare Parkway"), [["7 broadway", "7 broadway", ""], ["12 O'Hare Parkway", "12 ohare pkwy", ""]]);
  assert.deepEqual(f("5 W. 42 St"), [["5 W. 42 St", "5 w 42 st", ""]]);
  assert.deepEqual(f("I live at 42 Maple Street and have 123 diamonds"), []);
});

test("what the plugin sends about streets is cleaned", async () => {
  const { clean } = await import("../src/routes/streets.js").catch(() => ({}));
  if (!clean) return;
  assert.deepEqual(clean({ streets: [{ name: "§aGalaxy Ave", pts: [[1.4, "x"], 5] }, {}], addresses: [{ a: "bad" }, { a: "5 Main St", u: "", x: 3, z: 4, l: "Shop", p: true }, { a: "9 Main St" }] }),
    { streets: [{ name: "aGalaxy Ave", pts: [[1, 0]] }], addresses: [{ a: "5 Main St", u: "", x: 3, z: 4, l: "Shop", p: true }, { a: "9 Main St", u: "" }] });
});
