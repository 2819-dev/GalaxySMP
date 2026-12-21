// Staff Tools page: reports, members, word filter, ranks, economy and audit log.
import { money, moneyExact } from "/js/money.js";
import { toast, iconEl } from "/js/site.js";
import { h, openDialog, postJson, getJson, MUTE_LABELS, muteDialog, banDialog, voiceMuteDialog, select, field, lengthLabel } from "/js/dialog.js";
import { setupPanel } from "/js/staff-panel.js";
import { ranksDialog } from "/js/rank-picker.js";
import { setupAppeals } from "/js/appeals-panel.js";
import { setupEmoji } from "/js/emoji-panel.js";
import { setupRooms } from "/js/rooms-panel.js";
import { setupPlotPhotos } from "/js/plotphotos-panel.js";
import { setupPromos } from "/js/promos-panel.js";
import { setupBadges } from "/js/badges-panel.js";
import { setupPayments } from "/js/payments-panel.js";
import { setupJoins } from "/js/joins-panel.js";
import { setupPartners } from "/js/partners-panel.js";
import { setupServerControl } from "/js/servercontrol-panel.js";
import { setupMyPresence } from "/js/presence-panel.js";
import { MC_COLORS, hexOf, GRADIENTS, GRADIENT_HEX, paint, gradientCss, rankTag } from "/js/rank-paint.js";
import { badgeCanvas } from "/js/badge-pixels.js";

const $ = (id) => document.getElementById(id);
const ROLE_NAMES = { member: "Member", vip: "VIP", moderator: "Moderator", admin: "Admin" };
let me = null;
let power = 0;

const fmt = (d) => new Date(d).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// ---------- Tabs ----------
const loaders = {};
let currentTab = "overview";
function selectTab(name) {
  currentTab = name;
  document.querySelectorAll("#cp-nav [data-tab]").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === name ? "page" : "false"));
  document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== name));
  if (location.hash.slice(1).split("/")[0] !== name) history.replaceState(null, "", "#" + name);
  drawNav();
  loaders[name]?.();
}
document.querySelectorAll("#cp-nav [data-tab]").forEach((b) => b.addEventListener("click", () => selectTab(b.dataset.tab)));

// The sidebar (computers) groups the pages under headings. Phones get the same groups as a row,
// with the open group's pages as buttons underneath. Groups with no pages you can use are hidden.
function navGroups() {
  return [...document.querySelectorAll("#cp-nav .cp-group")].map((g) => ({
    el: g,
    name: g.querySelector(".cp-group-name")?.textContent || "Home",
    pages: [...g.querySelectorAll("[data-tab]")].filter((b) => !b.hidden),
  }));
}
function drawNav() {
  const groups = navGroups();
  for (const g of groups) if (g.el.hidden !== !g.pages.length) g.el.hidden = !g.pages.length;
  const usable = groups.filter((g) => g.pages.length);
  const open = usable.find((g) => g.pages.some((b) => b.dataset.tab === currentTab)) || usable[0];
  const count = (g) => g.pages.reduce((n, b) => n + Number(b.querySelector(".count-badge")?.dataset.n || 0), 0);
  const row = $("cp-groups");
  row.replaceChildren(...usable.map((g) => {
    const n = count(g);
    return h("button", { type: "button", "aria-current": g === open ? "true" : "false", onclick: () => selectTab(g.pages[0].dataset.tab) },
      g.name, n ? h("span", { class: "count-badge", text: String(n), "data-n": String(n) }) : null);
  }));
  const pages = $("cp-pages");
  pages.hidden = !open || open.pages.length < 2;
  pages.replaceChildren(...(open ? open.pages : []).map((b) => {
    const n = Number(b.querySelector(".count-badge")?.dataset.n || 0);
    return h("button", { type: "button", "aria-current": b.dataset.tab === currentTab ? "page" : "false", onclick: () => selectTab(b.dataset.tab) },
      b.firstChild.textContent.trim(), n ? h("span", { class: "count-badge", text: String(n), "data-n": String(n) }) : null);
  }));
}
// Pages are shown or hidden by role (and counts change) after start-up: keep both menus in step.
new MutationObserver(() => drawNav()).observe($("cp-nav"), { subtree: true, attributes: true, attributeFilter: ["hidden", "data-n"] });

function setBadge(name, n) {
  const b = $(`tab-${name}-count`);
  if (!b) return;
  b.textContent = n ? String(n) : "";
  b.dataset.n = String(n || 0);
}

function setCount(n) {
  const b = $("tab-reports-count");
  b.textContent = n ? String(n) : "";
  b.dataset.n = String(n || 0);
}

// ---------- Reports ----------
loaders.reports = async () => {
  const [data, game] = await Promise.all([getJson("/api/mod/reports"), getJson("/api/mod/game-reports")]);
  setCount(data.open.length + game.open.length);
  const gOpen = $("game-reports-open");
  gOpen.replaceChildren();
  if (!game.open.length) gOpen.append(h("div", { class: "panel empty", text: "No open in-game reports." }));
  for (const r of game.open) gOpen.append(gameReportCard(r));
  const open = $("reports-open");
  open.replaceChildren();
  if (!data.open.length) open.append(h("div", { class: "panel empty", text: "There are no open reports." }));
  for (const r of data.open) open.append(reportCard(r));

  const closed = $("reports-closed");
  closed.replaceChildren();
  if (!data.closed.length) closed.append(h("div", { class: "empty", text: "Nothing handled yet." }));
  for (const g of game.closed) {
    closed.append(h("div", { class: "audit-row", "data-at": g.resolvedAt },
      h("time", { text: fmt(g.resolvedAt) }),
      h("div", {}, h("b", { text: g.resolvedBy || "Staff" }), ` ${g.status === "dismissed" ? "dismissed" : "resolved"} an in-game report on `, h("b", { text: g.target })),
      h("div", { class: "detail", text: `${g.reason}${g.details ? `: ${g.details}` : ""} · ${g.resolution || ""}` })));
  }
  for (const c of data.closed) {
    closed.append(h("div", { class: "audit-row" },
      h("time", { text: fmt(c.resolvedAt) }),
      h("div", {}, h("b", { text: c.resolvedBy || "Staff" }), ` ${c.status === "dismissed" ? "dismissed" : "resolved"} a report on `, h("b", { text: c.author }), ` in #${c.channel}`),
      h("div", { class: "detail", text: `"${c.content.slice(0, 140)}" · ${c.resolution || ""}` })));
  }
};

const KIND_WORDS = { warn: "Warned", mute: "Muted", unmute: "Unmuted", kick: "Kicked", ban: "Banned", unban: "Unbanned" };
const lengthWord = (m) => lengthLabel(m);

function gameReportCard(r) {
  const card = h("article", { class: "panel report-card" });
  const where = r.x != null ? `${r.world || "Overworld"} ${r.x}, ${r.y}, ${r.z}` : null;
  card.append(
    h("div", { class: "meta" },
      h("span", {}, "Reported: ", h("b", { text: r.target })),
      h("span", {}, "By ", h("b", { text: r.reporter })),
      h("span", { text: fmt(r.at) }),
      where ? h("span", { class: "with-ic" }, iconEl("pin"), where) : null,
      r.world === "website" ? h("span", { class: "with-ic" }, iconEl("link"), "From the website") : null),
    h("div", { class: "quote", text: `${r.reason}${r.details ? `: ${r.details}` : ""}` }),
    r.history.length ? h("ul", { class: "report-list" }, r.history.map((x) => h("li", {},
      h("b", { text: KIND_WORDS[x.kind] || x.kind }),
      `${["mute", "ban"].includes(x.kind) ? ` (${lengthWord(x.minutes)})` : ""} by ${x.by}, ${fmt(x.at)}${x.reason ? `: ${x.reason}` : ""}`))) :
      h("p", { class: "text-3 small", style: "margin:0", text: "No warnings, mutes or bans in game yet." }),
    h("p", { class: "text-3 small", style: "margin:0", text: "To warn, mute, kick or ban, use /mod in game. To check for griefing, use /inspect or /rollback." }),
  );
  const done = async (outcome) => {
    try {
      await postJson(`/api/mod/game-reports/${r.id}/resolve`, { outcome });
      toast(outcome === "dismissed" ? "Report dismissed." : "Report resolved.");
      loaders.reports();
    } catch (e) { toast(e.message); }
  };
  card.append(h("div", { class: "row-actions" },
    h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Mark resolved", onclick: () => done("resolved") }),
    h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Dismiss", onclick: () => done("dismissed") })));
  return card;
}

function reportCard(r) {
  const card = h("article", { class: "panel report-card" });
  card.append(
    h("div", { class: "meta" },
      h("span", {}, "By ", h("b", { text: r.author.username }), ""),
      h("span", { text: `#${r.channel}` }),
      h("span", { text: fmt(r.messageAt) }),
      h("span", { text: `${r.count} report${r.count === 1 ? "" : "s"}` }),
      r.deleted ? h("span", { class: "pill-status banned", text: "Deleted" }) : null),
    h("div", { class: "quote", text: r.content }),
    h("ul", { class: "report-list" }, r.reports.map((x) => h("li", {}, h("b", { text: x.reporter }), `: ${x.reason}`))),
  );
  const actions = h("div", { class: "row-actions" });
  const target = { id: r.author.id, username: r.author.username, role: r.author.role };
  if (!r.deleted) {
    actions.append(h("button", {
      class: "btn btn-danger btn-sm", type: "button", text: "Delete message",
      onclick: () => openDialog({
        title: "Delete message",
        body: h("div", { class: "quote", text: r.content }),
        actions: [{ label: "Cancel" }, {
          label: "Delete", kind: "danger",
          onClick: async () => { await postJson(`/api/messages/${r.messageId}/delete`, { reason: `Reported: ${r.reports[0]?.reason || ""}` }); toast("Message deleted and reports resolved."); loaders.reports(); },
        }],
      }),
    }));
  }
  actions.append(
    h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Mute author", onclick: () => muteDialog(target, (m) => { toast(m); }) }),
    h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Mark resolved", onclick: () => resolve(r, "resolved") }),
    h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Dismiss", onclick: () => resolve(r, "dismissed") }),
  );
  card.append(actions);
  return card;
}

async function resolve(r, outcome) {
  try {
    await postJson(`/api/mod/reports/${r.messageId}/resolve`, { outcome });
    toast(outcome === "dismissed" ? "Report dismissed." : "Report resolved.");
    loaders.reports();
  } catch (e) {
    toast(e.message);
  }
}

// ---------- Members ----------
// Website accounts are part of the Members tab now (player cards in staff-panel.js).
loaders.members = () => loaders.players?.();

// Admins: give a member ranks (the same ranks as in game).
function memberRankDialog(m, done) {
  ranksDialog({ name: m.username, xuid: m.xuid, rankIds: m.rankIds || (m.rankId ? [m.rankId] : []), onSaved: done });
}

function memberRow(m) {
  const refresh = (msg) => { toast(msg); setTimeout(loaders.members, 300); };
  const status = [];
  if (m.owner) status.push(h("span", { class: "pill-status owner", text: "Owner" }));
  if (m.banned) status.push(h("span", { class: "pill-status banned", text: "Banned" }));
  if (m.mutedUntil) status.push(h("span", { class: "pill-status muted", text: `Muted until ${fmt(m.mutedUntil)}` }));
  if (m.voiceMutedUntil) status.push(h("span", { class: "pill-status muted", text: `Voice muted until ${fmt(m.voiceMutedUntil)}` }));
  if (m.globalMic) status.push(h("span", { class: "pill-status owner", text: "Global Mic" }));
  const row = h("div", { class: "member-row" },
    h("div", { class: "info" },
      h("strong", {}, ...[rankTag(m.rank), m.rank ? " " : null].filter(Boolean), m.rank ? paint(m.username, m.rank) : m.username, ...status),
      h("span", { text: `${m.rank ? m.rank.name : "No rank"} · ${m.platform === "bedrock" ? "Bedrock" : "Java"} · joined ${new Date(m.joined).toLocaleDateString()} · ${m.messages} message${m.messages === 1 ? "" : "s"} · reported ${m.reported}×` }),
      m.banned && m.banReason ? h("span", { style: "display:block", text: `Ban reason: ${m.banReason}` }) : null,
      m.mutedUntil && m.muteReason ? h("span", { style: "display:block", text: `Mute reason: ${m.muteReason}` }) : null));
  const canAct = !m.owner && m.id !== me.id && power > m.power;
  if (canAct) {
    const actions = h("div", { class: "row-actions" });
    if (m.mutedUntil) {
      actions.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Unmute", onclick: async () => { try { await postJson(`/api/mod/members/${m.id}/unmute`); refresh("Member unmuted."); } catch (e) { toast(e.message); } } }));
    } else if (!m.banned) {
      actions.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Mute", onclick: () => muteDialog(m, refresh) }));
    }
    if (m.voiceMutedUntil) {
      actions.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Voice unmute", onclick: async () => { try { await postJson(`/api/mod/members/${m.id}/voice-unmute`); refresh("Unmuted in voice."); } catch (e) { toast(e.message); } } }));
    } else if (!m.banned) {
      actions.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Voice mute", onclick: () => voiceMuteDialog(m, refresh) }));
    }
    if (power >= 100) {
      if (m.power < 50) {
        actions.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", text: m.globalMic ? "Take Global Mic" : "Give Global Mic", onclick: async () => { try { await postJson(`/api/mod/members/${m.id}/global-mic`, { allowed: !m.globalMic }); refresh(m.globalMic ? "Global Mic removed." : "Global Mic given."); } catch (e) { toast(e.message); } } }));
      }
      if (m.xuid) actions.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Ranks", onclick: () => memberRankDialog(m, refresh) }));
      if (m.banned) {
        actions.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Unban", onclick: async () => { try { await postJson(`/api/mod/members/${m.id}/unban`); refresh("Member unbanned."); } catch (e) { toast(e.message); } } }));
      } else {
        actions.append(h("button", { class: "btn btn-danger btn-sm", type: "button", text: "Ban", onclick: () => banDialog(m, refresh) }));
      }
    }
    row.append(actions);
  }
  return row;
}

// ---------- Word filter ----------
let words = [];
let reveal = false;
const mask = (w) => (reveal ? w : w[0] + "•".repeat(Math.max(1, w.length - 1)));

loaders.words = async () => {
  loadChatFilter();
  loadBlocks();
  words = (await getJson("/api/mod/words")).words;
  renderWords();
};

function renderWords() {
  const q = $("word-search").value.trim().toLowerCase();
  const list = $("word-list");
  list.replaceChildren();
  const shown = words.filter((w) => !q || w.word.includes(q));
  const safeN = words.filter((w) => w.match === "safe").length;
  list.append(h("p", { class: "text-3 small", style: "margin:0 0 12px", text: `${words.length - safeN} blocked words${safeN ? ` and ${safeN} safe words` : ""} on the list${q ? `, ${shown.length} matching` : ""}.` }));
  for (const w of shown) {
    list.append(h("span", { class: "word-chip", title: w.addedBy ? `Added by ${w.addedBy}` : "Starter list" },
      mask(w.word),
      h("span", { class: `kind${w.match === "safe" ? " safe" : ""}`, text: w.match === "contains" ? "anywhere" : w.match === "safe" ? "safe" : "word" }),
      h("button", {
        class: "icon-btn", type: "button", "aria-label": `Remove ${w.word}`,
        onclick: async () => {
          try { await postJson(`/api/mod/words/${w.id}/delete`); toast("Removed from the filter."); loaders.words(); } catch (e) { toast(e.message); }
        },
      }, iconEl("x"))));
  }
}

$("word-search").addEventListener("input", renderWords);
$("word-reveal").addEventListener("click", () => {
  reveal = !reveal;
  $("word-reveal").textContent = reveal ? "Hide words" : "Show words";
  renderWords();
});
$("word-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await postJson("/api/mod/words", { word: $("word-input").value, match: $("word-match").value });
    $("word-input").value = "";
    toast("Added to the filter.");
    loaders.words();
  } catch (ex) {
    toast(ex.message);
  }
});

// ---------- Word filter switch (one switch for the game and the website) ----------
let cfEnabled = null;
async function loadChatFilter() {
  const btn = $("cf-toggle");
  try {
    const data = await getJson("/api/mod/chatfilter");
    cfEnabled = data.enabled;
    $("cf-status").textContent = data.enabled
      ? "ON in game and on the website. Bad words from the list below are blocked on the website and scrambled in Minecraft chat. Links, personal info and spam are always checked."
      : "OFF in game and on the website. Bad words aren't checked; links, personal info and spam still are.";
    if (!data.serverOnline) $("cf-status").textContent += " (The server is offline: in game it changes when you use /chatfilter there.)";
    btn.textContent = data.enabled ? "Turn off" : "Turn on";
    btn.className = `btn ${data.enabled ? "btn-secondary" : "btn-primary"}`;
    btn.disabled = false;
  } catch (e) { $("cf-status").textContent = e.message; }
}
$("cf-toggle").addEventListener("click", async () => {
  $("cf-toggle").disabled = true;
  try {
    const r = await postJson("/api/mod/chatfilter", { enabled: !cfEnabled });
    toast(`Word filter turned ${r.enabled ? "on" : "off"}${r.inGame ? " in game and on the website." : " on the website. The server is offline, so use /chatfilter in game too."}`);
    setTimeout(loadChatFilter, 800);
  } catch (e) { toast(e.message); $("cf-toggle").disabled = false; }
});

// ---------- Test a message ----------
$("ft-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const out = $("ft-result");
  const text = $("ft-input").value;
  if (!text.trim()) return;
  try {
    const r = await postJson("/api/mod/filter-test", { text });
    out.hidden = false;
    out.className = `ft-result ${r.passes ? "ok" : "bad"}`;
    const offNow = r.filterOff && r.reason === "profanity";
    out.className = `ft-result ${r.passes || offNow ? "ok" : "bad"}`;
    out.textContent = r.passes ? "Allowed."
      : offNow ? `Allowed right now, because the word filter is off. When it's on, this is blocked (${r.detail}).`
      : `Blocked: ${r.message}${r.detail ? ` ${r.detail}.` : ""}`;
  } catch (ex) { toast(ex.message); }
});

// ---------- Blocked messages (last 7 days) ----------
const BLOCK_REASONS = { profanity: "Bad word", personal: "Personal info", link: "Link", spam: "Spam", caps: "All caps", length: "Too long", empty: "Empty" };
async function loadBlocks() {
  const box = $("fb-list");
  let d;
  try { d = await getJson("/api/mod/filter-blocks"); } catch (e) { box.replaceChildren(h("p", { class: "text-3", text: e.message })); return; }
  if (!d.blocks.length) { box.replaceChildren(h("p", { class: "text-3 small", style: "margin:0", text: "Nothing blocked in the last 7 days." })); return; }
  box.replaceChildren(...d.blocks.map((b) => h("div", { class: "fb-row" },
    h("div", { class: "fb-top" }, h("b", { text: b.username || "Someone" }), h("span", { class: `fb-reason fb-${b.reason}`, text: BLOCK_REASONS[b.reason] || b.reason }),
      h("span", { class: "text-3 small", text: `${b.place === "dm" ? "DM" : "Chat"} · ${new Date(b.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` })),
    h("p", { class: "fb-text", text: b.content }),
    b.detail ? h("p", { class: "text-3 small", style: "margin:0", text: b.detail }) : null)));
}
$("fb-refresh").addEventListener("click", loadBlocks);

// ---------- Audit log ----------
let auditBefore = null;
const DESCRIBE = {
  "message.delete": (e) => ["deleted a message by ", e.target],
  "user.mute": (e) => ["muted ", e.target, ` for ${lengthLabel(e.details.minutes)}`],
  "user.unmute": (e) => ["unmuted ", e.target],
  "user.ban": (e) => ["banned ", e.target],
  "user.unban": (e) => ["unbanned ", e.target],
  "user.role": (e) => ["changed the role of ", e.target, ` from ${ROLE_NAMES[e.details.from] || e.details.from} to ${ROLE_NAMES[e.details.to] || e.details.to}`],
  "report.resolve": () => ["resolved a report"],
  "report.dismiss": () => ["dismissed a report"],
  "voice.mute": (e) => ["muted ", e.target, ` in voice for ${lengthLabel(e.details.minutes)}`],
  "voice.unmute": (e) => ["unmuted ", e.target, " in voice"],
  "voice.kick": (e) => ["removed ", e.target, " from voice"],
  "voice.global_grant": (e) => ["gave the Global Mic to ", e.target],
  "voice.global_revoke": (e) => ["took the Global Mic from ", e.target],
  "rank.create": (e) => [`created the rank ${e.details.rank} [${e.details.prefix}]`],
  "rank.update": (e) => [`edited the rank ${e.details.rank}`],
  "rank.delete": (e) => [`deleted the rank ${e.details.rank}`],
  "rank.assign": (e) => [`gave ${e.details.player} the rank ${e.details.rank}`],
  "rank.remove": (e) => [`removed the rank from ${e.details.player}`],
  "economy.money": (e) => [e.details.action === "set" ? `set ${e.details.player}'s money to ${money(e.details.cents)}` : e.details.action === "add" ? `gave ${e.details.player} ${money(e.details.cents)}` : `took ${money(e.details.cents)} from ${e.details.player}`],
  "promo.create": (e) => [`made promo code ${e.details.code} (${e.details.offer}${e.details.members ? `, for ${e.details.members} member${e.details.members === 1 ? "" : "s"}` : ""})`],
  "promo.pause": (e) => [`paused promo code ${e.details.code}`],
  "promo.resume": (e) => [`turned on promo code ${e.details.code}`],
  "promo.delete": (e) => [`deleted promo code ${e.details.code}`],
  "member.real_name": (e) => [e.details.set ? `set ${e.details.member}'s real name` : `removed ${e.details.member}'s real name`],
  "badge.create": (e) => [`made the badge ${e.details.badge}`],
  "badge.delete": (e) => [`deleted the badge ${e.details.badge}`],
  "badge.award": (e) => [`gave the badge ${e.details.badge} to ${e.details.members} member${e.details.members === 1 ? "" : "s"}`],
  "badge.revoke": (e) => [`took the badge ${e.details.badge} from ${e.details.members} member${e.details.members === 1 ? "" : "s"}`],
  "credits.give": (e) => [`gave ${e.details.to} $${(e.details.cents / 100).toFixed(2)} of credits`],
  "credits.take": (e) => [`took $${(e.details.cents / 100).toFixed(2)} of credits from ${e.details.to}`],
  "credits.gift": (e) => [`gifted $${(e.details.cents / 100).toFixed(2)} of credits to ${e.details.to}`],
  "payment.refunded": (e) => [`a $${(e.details.cents / 100).toFixed(2)} payment was refunded (${e.details.item})`],
  "economy.shop": (e) => [`changed the shop prices (${e.details.categories} categories, ${e.details.items} items)`],
  "economy.shop_reset": () => ["reset the shop to the built-in prices"],
  "help.save": () => ["edited the in-game Help menu"],
  "plan.give": (e) => [`gave ${e.details.player} ${e.details.plan}${e.details.days ? ` for ${e.details.days} days` : ""}`],
  "plan.remove": (e) => [`removed ${e.details.player}'s plan`],
  "help.reset": () => ["reset the in-game Help menu"],
  "welcome.save": () => ["edited the join screen"],
  "welcome.reset": () => ["reset the join screen"],
  "filter.add": () => ["added a word to the filter"],
  "chatfilter.on": () => ["turned the in-game chat filter on"],
  "chatfilter.off": () => ["turned the in-game chat filter off"],
  "filter.remove": () => ["removed a word from the filter"],
  "game.warn": (e) => ["warned ", e.details.player, " in game"],
  "game.mute": (e) => ["muted ", e.details.player, ` in game for ${lengthWord(e.details.minutes)}`],
  "game.unmute": (e) => ["unmuted ", e.details.player, " in game"],
  "game.kick": (e) => ["kicked ", e.details.player, " from the server"],
  "game.ban": (e) => ["banned ", e.details.player, ` from the server (${lengthWord(e.details.minutes)})`],
  "game.unban": (e) => ["unbanned ", e.details.player, " from the server"],
  "game_report.resolve": () => ["resolved an in-game report"],
  "game_report.dismiss": () => ["dismissed an in-game report"],
  "game.rollback": (e) => ["rolled back ", e.details.player, `'s blocks (${e.details.blocks} blocks, last ${e.details.span})`],
};

function auditRow(e) {
  const parts = (DESCRIBE[e.action] || (() => [e.action]))(e);
  const by = e.details && e.details.by;
  const who = by && /\(in game\)$/.test(by) ? by : e.actor || by || "Someone";
  const line = h("div", {}, h("b", { text: who }), " ");
  parts.forEach((p, i) => line.append(i % 2 === 1 ? h("b", { text: p || "a removed member" }) : p));
  const extra = [];
  if (e.details?.reason) extra.push(`Reason: ${e.details.reason}`);
  if (e.details?.content) extra.push(`Message: "${e.details.content.slice(0, 160)}"`);
  if (e.details?.note && (e.action.startsWith("report.") || e.action.startsWith("game_report."))) extra.push(`Note: ${e.details.note}`);
  if (e.details?.word) extra.push(`Word: ${mask(e.details.word)} (${e.details.match === "contains" ? "anywhere" : "whole word"})`);
  return h("div", { class: "audit-row" }, h("time", { text: fmt(e.at) }), line, extra.length ? h("div", { class: "detail", text: extra.join(" · ") }) : null);
}

async function loadAudit(more) {
  const data = await getJson(`/api/mod/audit${more && auditBefore ? `?before=${auditBefore}` : ""}`);
  const list = $("audit-list");
  if (!more) list.replaceChildren();
  if (!more && !data.entries.length) list.append(h("div", { class: "empty", text: "No staff actions yet." }));
  for (const e of data.entries) list.append(auditRow(e));
  auditBefore = data.entries.length ? data.entries[data.entries.length - 1].id : auditBefore;
  $("audit-more").hidden = !data.hasMore;
}
loaders.audit = () => loadAudit(false);
$("audit-more").addEventListener("click", () => loadAudit(true));

// ---------- Ranks (Admins) ----------
const STAFF_POWERS = [["", "None"], ["3", "Moderator"], ["4", "Admin"]];
let rankSearchTimer;
let rankData = null;
const PERM_PREFIXES = ["minecraft.command.", "endstone.command.", "galaxylink.command."];

// Looks like the name line in game: the rank badge, then the name in the rank's main color (one color in game).
function rankPreview(prefix, color, name, icon, message, gradient) {
  const chain = gradient ? (GRADIENTS.find((g) => g[0] === gradient) || [])[2] : null;
  const solid = { color: chain ? chain[Math.floor(chain.length / 2)] : color };
  const span = h("span", { class: "rank-preview" });
  span.append(rankTag({ prefix, color, gradient, icon }), h("b", {}, paint(name, solid)));
  if (message) span.append(h("span", { class: "text-3", text: " → " }), h("span", { text: message }));
  return span;
}

// ---- Rank order: every rank plus the Galaxy+ / Pro+ plan tags, top = shown first ----
const PLAN_TAGS = {
  "plan:pro": { name: "Pro+ plan", prefix: "PRO+", color: "d", gradient: "royal", icon: "wingeddiamond" },
  "plan:plus": { name: "Galaxy+ plan", prefix: "GALAXY+", color: "b", gradient: "aurora", icon: "star" },
};

function currentOrder() {
  const pp = rankData.planPriority || { pro: 50, plus: 60 };
  const items = rankData.ranks.map((r) => ({ key: `rank:${r.id}`, pri: r.priority ?? 100, pos: r.position ?? 0, r }));
  for (const k of ["pro", "plus"]) items.push({ key: `plan:${k}`, pri: pp[k] ?? 100, pos: -1, r: PLAN_TAGS[`plan:${k}`] });
  return items.sort((a, b) => a.pri - b.pri || a.pos - b.pos).map((x) => x.key);
}

// A list with up/down buttons. highlight = the key of the rank being edited ("new" for a new rank).
// Returns { el, order(), changed() }.
function rankOrderList(highlight, newLabel) {
  const start = currentOrder();
  if (highlight === "new") start.push("new");
  let order = [...start];
  const el = h("ol", { class: "rank-order" });
  const labelOf = (key) => {
    if (key === "new") return { name: newLabel?.() || "New rank", prefix: newLabel?.prefix?.() || "NEW", color: "f" };
    if (PLAN_TAGS[key]) return PLAN_TAGS[key];
    return rankData.ranks.find((r) => `rank:${r.id}` === key);
  };
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    draw(order[j]);
  };
  const draw = (focusKey) => {
    el.replaceChildren(...order.map((key, i) => {
      const r = labelOf(key);
      const up = h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "↑", "aria-label": `Move ${r.name} up`, disabled: i === 0, onclick: () => move(i, -1) });
      const down = h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "↓", "aria-label": `Move ${r.name} down`, disabled: i === order.length - 1, onclick: () => move(i, 1) });
      up.dataset.key = key; down.dataset.key = key;
      return h("li", { class: `rank-order-row${key === highlight ? " is-current" : ""}` },
        h("span", { class: "rank-order-n", text: String(i + 1) }),
        h("span", { class: "rank-order-tag" }, rankPreview(r.prefix, r.color, r.name, r.icon, null, r.gradient)),
        key === highlight ? h("span", { class: "rank-order-note", text: "This rank" }) : null,
        h("span", { class: "rank-order-btns" }, up, down));
    }));
    if (focusKey) el.querySelector(`button[data-key="${CSS.escape(focusKey)}"]:not([disabled])`)?.focus();
  };
  draw();
  return { el, redraw: () => draw(), order: () => [...order], changed: () => order.join() !== start.join() };
}

async function saveOrder(order) {
  await postJson("/api/mod/ranks/order", { order });
}

function splitPerms(perms) {
  const commands = [];
  const other = [];
  for (const p of perms) {
    const pre = PERM_PREFIXES.find((x) => p.startsWith(x));
    if (pre) commands.push(p.slice(pre.length)); else other.push(p);
  }
  return { commands, other };
}

loaders.ranks = async () => {
  const q = $("rank-player-search").value.trim();
  rankData = await getJson(`/api/mod/ranks?q=${encodeURIComponent(q)}`);
  const list = $("rank-list");
  list.replaceChildren();
  if (!rankData.ranks.length) list.append(h("div", { class: "empty", text: "No ranks yet. Select New rank to create one." }));
  const place = currentOrder();
  for (const r of rankData.ranks) {
    const wp = r.webPerms || [];
    const { commands } = splitPerms(r.permissions);
    list.append(h("div", { class: "member-row" },
      h("div", { class: "info" },
        h("strong", {}, rankPreview(r.prefix, r.color, r.name, r.icon, null, r.gradient)),
        h("span", { text: `#${place.indexOf(`rank:${r.id}`) + 1} in rank order · ${r.players} player${r.players === 1 ? "" : "s"} · ${commands.length ? "Commands: " + commands.map((c) => "/" + c).join(" ") : "No commands"} · ${wp.length ? `${wp.length} website permission${wp.length === 1 ? "" : "s"}` : "No website permissions"}` })),
      h("div", { class: "row-actions" },
        h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Edit", onclick: () => rankDialog(r) }),
        h("button", { class: "btn btn-danger btn-sm", type: "button", text: "Delete", onclick: () => deleteRank(r) }))));
  }
  renderPlanPriority();
  renderRankPlayers();
};

// Galaxy+ / Pro+ tags take part in the same priority order as ranks.
function renderPlanPriority() {
  let box = $("plan-priority");
  if (!box) {
    box = h("div", { id: "plan-priority", class: "plan-priority" });
    $("rank-list").after(box);
  }
  const list = rankOrderList(null);
  const save = h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Save order", onclick: async () => {
    try { await saveOrder(list.order()); toast("Rank order saved."); loaders.ranks(); }
    catch (e) { toast(e.message); }
  } });
  box.replaceChildren(
    h("h3", { text: "Rank order" }),
    h("p", { class: "text-3 small", text: "Higher in the list wins. A player who has a rank and a Galaxy+ or Pro+ plan shows only one tag: whichever is higher here. Ranks are listed in this order everywhere." }),
    list.el,
    h("div", { class: "plan-priority-row" }, save));
}

function renderRankPlayers() {
  const box = $("rank-players");
  box.replaceChildren();
  if (!rankData.players.length) { box.append(h("div", { class: "empty", text: "No players found." })); return; }
  for (const p of rankData.players) {
    const mine = rankData.ranks.filter((r) => p.rankIds.includes(r.id));
    const tags = h("span", { class: "rank-player-tags" }, ...(mine.length ? mine.map((r) => rankTag(r)) : [h("span", { class: "text-3", text: "No rank" })]));
    const edit = h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Ranks",
      onclick: () => ranksDialog({ name: p.gamertag, xuid: p.xuid, rankIds: p.rankIds, onSaved: (msg) => { toast(msg); loaders.ranks(); } }) });
    box.append(h("div", { class: "member-row" },
      h("div", { class: "info" }, h("strong", {}, p.gamertag, p.linked ? h("span", { class: "pill-status owner", text: "Website account" }) : null),
        h("span", { text: `Last seen ${fmt(p.lastSeen)}` }), tags),
      edit));
  }
}

$("rank-player-search").addEventListener("input", () => { clearTimeout(rankSearchTimer); rankSearchTimer = setTimeout(loaders.ranks, 300); });
$("rank-new").addEventListener("click", () => rankDialog(null));

// A row of toggle buttons (colors, icons). Returns { el, value() }.
function choiceGrid(label, options, initial, render) {
  let value = initial;
  const el = h("div", { class: "choice-grid", role: "group", "aria-label": label });
  const buttons = options.map(([v, name]) => {
    const b = h("button", { type: "button", title: name, "aria-label": name, "aria-pressed": String(v === value) }, render(v, name));
    b.addEventListener("click", () => {
      value = v;
      buttons.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return b;
  });
  el.append(...buttons);
  return { el, value: () => value };
}

// Type a command and press Enter (or space / comma) to add it as a chip.
function commandChips(initial) {
  const list = [...initial];
  const input = h("input", { id: "rank-commands", placeholder: list.length ? "Add another…" : "Type a command, like time, then press Enter", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
  const box = h("div", { class: "chips", onclick: () => input.focus() });
  const draw = () => {
    box.replaceChildren(...list.map((c, i) => h("span", { class: "chip" }, "/" + c,
      h("button", { type: "button", "aria-label": `Remove /${c}`, text: "×", onclick: (e) => { e.stopPropagation(); list.splice(i, 1); draw(); } }))), input);
  };
  const add = () => {
    for (const part of input.value.split(/[\s,]+/)) {
      const c = part.trim().replace(/^\/+/, "").toLowerCase();
      if (c && /^[a-z0-9_-]{1,40}$/.test(c) && !list.includes(c)) list.push(c);
    }
    input.value = "";
    draw();
    input.focus();
  };
  input.addEventListener("keydown", (e) => {
    if (["Enter", " ", ","].includes(e.key)) { e.preventDefault(); add(); }
    else if (e.key === "Backspace" && !input.value && list.length) { list.pop(); draw(); input.focus(); }
  });
  input.addEventListener("blur", () => { if (input.value.trim()) add(); });
  draw();
  return { el: box, value: () => { if (input.value.trim()) add(); return [...list]; } };
}

// Website permissions for a rank: a searchable list of switches, grouped (Community, Moderation, Admin Panel).
function webPermPicker(all, selected) {
  const on = new Set(selected);
  const search = h("input", { class: "input", type: "search", id: "rank-perm-search", placeholder: "Search permissions, e.g. pin, ban, Meet The Team", autocomplete: "off" });
  const count = h("span", { class: "text-3 small" });
  const list = h("div", { class: "wp-list" });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const groups = new Map();
    for (const p of all) {
      if (q && !`${p.label} ${p.hint || ""} ${p.group}`.toLowerCase().includes(q)) continue;
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group).push(p);
    }
    list.replaceChildren(...[...groups].map(([g, items]) => h("div", { class: "wp-group" },
      h("div", { class: "wp-group-head" }, h("b", { text: g }),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: items.every((p) => on.has(p.key)) ? "Clear all" : "Select all", onclick: () => {
          const all = items.every((p) => on.has(p.key));
          items.forEach((p) => (all ? on.delete(p.key) : on.add(p.key)));
          draw();
        } })),
      ...items.map((p) => {
        const box = h("input", { type: "checkbox", checked: on.has(p.key) });
        box.addEventListener("change", () => { box.checked ? on.add(p.key) : on.delete(p.key); count.textContent = `${on.size} selected`; });
        return h("label", { class: "wp-item" }, box, h("span", {}, h("span", { class: "wp-label", text: p.label }), p.hint ? h("span", { class: "wp-hint", text: p.hint }) : null));
      }))));
    if (!groups.size) list.replaceChildren(h("p", { class: "text-3 small", text: "No permissions match that." }));
    count.textContent = `${on.size} selected`;
  };
  search.addEventListener("input", draw);
  draw();
  return { el: h("div", { class: "wp" }, h("div", { class: "wp-top" }, search, count), list), value: () => [...on] };
}

function rankDialog(rank) {
  const r = rank || { name: "", prefix: "", color: "f", icon: null, gradient: null, permissions: [], webPerms: [] };
  const { commands, other: allOther } = splitPerms(r.permissions);
  const MG = "galaxylink.minigames.staff";
  const other = allOther.filter((x) => x !== MG);
  const mgStaff = h("input", { type: "checkbox", id: "rank-mg", checked: allOther.includes(MG) });
  const name = h("input", { class: "input", id: "rank-name", maxlength: 24, value: r.name, placeholder: "e.g. Builder" });
  const prefix = h("input", { class: "input", id: "rank-prefix", maxlength: 16, value: r.prefix, placeholder: "e.g. BUILDER" });
  const color = choiceGrid("Color", MC_COLORS.map(([c, n]) => [c, n]), r.color, (c) => { const s = h("span", { class: "swatch" }); s.style.background = hexOf(c); return s; });
  const gradient = choiceGrid("Gradient", [["", "No gradient"], ...GRADIENTS.map(([k, label]) => [k, label])], r.gradient || "", (v) => {
    if (!v) return h("span", { text: "None" });
    const sw = h("span", { class: "swatch swatch-wide" });
    sw.style.background = gradientCss(v);
    return sw;
  });
  const icon = choiceGrid("Icon", [["", "No icon"], ...rankData.icons.map((i) => [i, i[0].toUpperCase() + i.slice(1)])], r.icon || "",
    (v) => (v ? h("img", { src: `/img/ranks/rank_${v}.png`, alt: "" }) : h("span", { text: "None" })));
  const webPerms = webPermPicker(rankData.webPerms || [], r.webPerms || []);
  const quota = h("input", { class: "input", id: "rank-quota", type: "number", min: 0, max: 100, step: 0.5, inputmode: "decimal",
    value: r.shiftQuotaMin ? String(Math.round((r.shiftQuotaMin / 60) * 10) / 10) : "", placeholder: "No quota" });
  const cmds = commandChips(commands);
  const orderList = rankOrderList(rank ? `rank:${rank.id}` : "new", Object.assign(() => name.value.trim() || "New rank", { prefix: () => prefix.value.trim() || "NEW" }));
  const advanced = h("input", { class: "input", id: "rank-other", placeholder: "someplugin.permission, another.one", value: other.join(", ") });
  const preview = h("div", { class: "rank-preview-box" });
  const gamePreview = h("div", { class: "rank-game-preview", "aria-label": "How the badge looks in game" });
  const update = () => {
    preview.replaceChildren(rankPreview(prefix.value || "PREFIX", color.value(), "VisionDevs", icon.value(), "hello!", gradient.value()));
    // exactly what the game draws (the same pixels as the in-game badge picture), on a chat-colored background
    const g = gradient.value();
    const stops = g && GRADIENT_HEX[g] ? GRADIENT_HEX[g] : [hexOf(color.value() || "f")];
    gamePreview.replaceChildren(h("span", { class: "rgp-label", text: "In game" }),
      h("div", { class: "rgp-line" }, badgeCanvas(prefix.value || "PREFIX", stops, icon.value() || null, 3), h("span", { class: "rgp-name", text: "VisionDevs" })),
      h("div", { class: "rgp-msg", text: "hello!" }));
  };
  [name, prefix, color.el, gradient.el, icon.el].forEach((el) => el.addEventListener("input", update));
  if (!rank) [name, prefix].forEach((el) => el.addEventListener("input", orderList.redraw));
  update();
  openDialog({
    title: rank ? `Edit ${rank.name}` : "New rank",
    body: h("div", { class: "form" },
      preview, gamePreview,
      field("Rank name", name),
      field("Prefix", prefix, "The name on the rank badge, in chat and above heads."),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Rank order" }), orderList.el,
        h("p", { class: "hint", text: "Move this rank up or down. Higher wins: a player with this rank and a Galaxy+ or Pro+ plan shows whichever tag is higher in this list." })),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Color" }), color.el),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Gradient (optional)" }), gradient.el,
        h("p", { class: "hint", text: "The badge's background. In game the player's name is one color from it; on the website the name shows the whole gradient." })),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Icon" }), icon.el,
        h("p", { class: "hint", text: "Shown in white inside the badge, before the prefix." })),
      h("div", { class: "field" }, h("label", { class: "field-label", for: "rank-commands", text: "Commands this rank can use" }), cmds.el,
        h("p", { class: "hint", text: "Type a command name and press Enter, for example time, weather, gamemode or tp. A command includes everything after it: time also allows /time set day. Players don't need to be operators." })),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Website permissions" }), webPerms.el,
        h("p", { class: "hint", text: "What players with this rank can do on galaxymc.us. Separate from the in-game commands above. Players get the permissions of every rank they have." })),
      field("Weekly shift quota (hours)", quota, "For staff ranks: hours on shift each week (Community > #Shifts). Empty = no quota."),
      h("label", { class: "check" }, mgStaff, "Minigame Staff ", h("span", { class: "text-3 small", text: "(can accept or decline minigame host requests at the Minigame Computers)" })),
      h("details", {}, h("summary", { class: "text-3 small", text: "Advanced: other permission nodes" }),
        field("Permission nodes", advanced, "For other plugins' permissions, separated by commas."))),
    actions: [{ label: "Cancel" }, {
      label: rank ? "Save" : "Create", kind: "primary",
      onClick: async () => {
        const res = await postJson(`/api/mod/ranks/${rank ? "update" : "create"}`, {
          id: rank?.id, name: name.value, prefix: prefix.value, color: color.value(), gradient: gradient.value() || null, icon: icon.value() || null,
          webPerms: webPerms.value(), commands: cmds.value(), shiftQuotaMin: Math.round((Number(quota.value) || 0) * 60),
          permissions: advanced.value.split(",").map((s) => s.trim()).filter((x) => x && x !== MG).concat(mgStaff.checked ? [MG] : []),
        });
        if (orderList.changed() || !rank) {
          const id = rank?.id ?? res.rank?.id;
          if (id != null) await saveOrder(orderList.order().map((k) => (k === "new" ? `rank:${id}` : k)));
        }
        toast(rank ? "Rank saved." : "Rank created.");
        loaders.ranks();
      },
    }],
  });
}

function deleteRank(r) {
  openDialog({
    title: `Delete ${r.name}?`,
    body: h("p", { class: "text-2", text: `${r.players} player${r.players === 1 ? "" : "s"} will lose this rank, its prefix and its commands.` }),
    actions: [{ label: "Cancel" }, {
      label: "Delete rank", kind: "danger",
      onClick: async () => { await postJson("/api/mod/ranks/delete", { id: r.id }); toast("Rank deleted."); loaders.ranks(); },
    }],
  });
}

// ---------- Economy (Admins) ----------

let ecoData = null;
let ecoShop = null;
let ecoDirty = false;
let ecoSearchTimer;

// Licenses and permits (shared with Galaxy Business). Mounted once: it reloads itself after every decision.
let licensesOn = false;
function loadLicenses() {
  if (licensesOn) return;
  licensesOn = true;
  import("/biz/industry.js").then((m) => m.mountLicenseAdmin($("eco-licenses"), { toast, onCount: (n) => setBadge("economy", n) }))
    .catch(() => { licensesOn = false; $("eco-licenses").replaceChildren(h("p", { class: "text-3 small", text: "Licenses couldn't load. Open this tab again." })); });
}

loaders.economy = async () => {
  const q = $("eco-search").value.trim();
  ecoData = await getJson(`/api/mod/economy?q=${encodeURIComponent(q)}`);
  $("eco-server").textContent = ecoData.serverOnline ? "The server is connected: changes apply in game within seconds." : "The server isn't connected right now. Price changes are saved and sent when it's back; money can only be changed while it's online.";
  $("eco-server").className = `small ${ecoData.serverOnline ? "text-3" : "text-warn"}`;
  renderEcoPlayers();
  if (!ecoDirty) { ecoShop = structuredClone(ecoData.shop); renderShop(); }
  loadLicenses();
  import("/js/bank-panel.js").then((m) => m.loadBankPanel($("eco-bank"), toast)).catch(() => {});
};
$("eco-search").addEventListener("input", () => { clearTimeout(ecoSearchTimer); ecoSearchTimer = setTimeout(loaders.economy, 300); });

function renderEcoPlayers() {
  const box = $("eco-players");
  box.replaceChildren();
  if (!ecoData.players.length) { box.append(h("div", { class: "empty", text: "No players found. Players appear after they join the server." })); return; }
  for (const p of ecoData.players) {
    box.append(h("div", { class: "member-row" },
      h("div", { class: "info" },
        h("strong", {}, p.gamertag, p.op ? h("span", { class: "pill-status owner", text: "Operator · ∞" }) : null,
          p.plan ? h("span", { class: `pill-status plan-pill-${p.plan}`, text: `${PLAN_NAMES[p.plan]}${p.planExpires ? " until " + new Date(p.planExpires).toLocaleDateString() : ""}` }) : null),
        h("span", {}, h("span", { class: "money-cell", text: p.cents == null ? "No balance yet" : money(p.cents) }), ` · last seen ${fmt(p.lastSeen)}`)),
      h("div", { class: "row-actions" },
        h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Change money", onclick: () => moneyDialog(p) }),
        h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Plan", onclick: () => planDialog(p) }))));
  }
}

const PLAN_NAMES = { plus: "Galaxy+", pro: "Galaxy Pro+" };

function planDialog(p) {
  const plan = select("plan-choice", [["", "Galaxy Free (no plan)"], ["plus", "Galaxy+"], ["pro", "Galaxy Pro+"]], p.plan || "");
  const days = select("plan-days", [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "1 year"], ["0", "No end date"]], "30");
  const extra = h("input", { class: "input", id: "plan-extra", type: "number", min: 0, max: 50, value: String(p.extraPlots || 0) });
  openDialog({
    title: `Plan for ${p.gamertag}`,
    body: h("div", { class: "form" },
      field("Plan", plan),
      field("How long", days, "Paid plans also cost $1,000 of in-game money every 30 days, taken automatically in game. Perks pause if they can't pay. Operators never pay."),
      field("Extra plots", extra, "Plots on top of the plan's (Free 1, Galaxy+ 3, Pro+ 5). Same as buying the $1.00 extra plot."),
      p.plan ? h("p", { class: "text-3 small", style: "margin:0", text: `Now: ${PLAN_NAMES[p.plan]}${p.planExpires ? " until " + fmt(p.planExpires) : " (no end date)"}` }) : null),
    actions: [{ label: "Cancel" }, {
      label: "Save", kind: "primary",
      onClick: async () => {
        const res = await postJson("/api/mod/economy/plan", { xuid: p.xuid, plan: plan.value || null, days: Number(days.value), extraPlots: Number(extra.value || 0) });
        toast(plan.value ? `${p.gamertag} now has ${PLAN_NAMES[plan.value]}.${res.sent ? "" : " It applies when the server is online."}` : `Plan removed from ${p.gamertag}.`);
        loaders.economy();
      },
    }],
  });
}

function moneyDialog(p) {
  const action = select("eco-action", [["add", "Give money"], ["take", "Take money"], ["set", "Set balance to"]], "add");
  const amount = h("input", { class: "input", id: "eco-amount", inputmode: "decimal", placeholder: "e.g. 1000", autocomplete: "off" });
  openDialog({
    title: `Money for ${p.gamertag}`,
    body: h("div", { class: "form" },
      h("p", { class: "text-2", style: "margin:0", text: `Current balance: ${p.cents == null ? "none yet" : `${money(p.cents)} (${moneyExact(p.cents)})`}` }),
      field("Action", action), field("Amount in dollars", amount, "Works for offline players too, as long as the server is online.")),
    actions: [{ label: "Cancel" }, {
      label: "Save", kind: "primary",
      onClick: async () => {
        const res = await postJson("/api/mod/economy/money", { xuid: p.xuid, action: action.value, amount: amount.value });
        toast(`${p.gamertag} now has ${money(res.cents)}.`);
        loaders.economy();
      },
    }],
  });
}

function priceInput(label, value, onChange) {
  const input = h("input", { class: "input", inputmode: "decimal", value: value ?? "", placeholder: "Off", "aria-label": label });
  input.addEventListener("input", () => onChange(input.value.trim() === "" ? null : input.value.trim()));
  return h("label", {}, label, input);
}

function markDirty() {
  ecoDirty = true;
  $("eco-save").disabled = false;
  $("eco-status").textContent = "Unsaved changes";
}

function renderShop() {
  const box = $("eco-shop");
  const open = new Set([...box.querySelectorAll("details[open]")].map((d) => d.dataset.i));
  box.replaceChildren();
  ecoShop.categories.forEach((cat, ci) => {
    const items = h("div", { class: "eco-items" });
    cat.items.forEach((it, ii) => {
      const nameIn = h("input", { class: "input", value: it.name, "aria-label": "Item name", placeholder: "Name" });
      nameIn.addEventListener("input", () => { it.name = nameIn.value; markDirty(); });
      items.append(h("div", { class: "eco-item" },
        h("label", {}, it.id.replace("minecraft:", ""), nameIn),
        priceInput("Buy $", it.buy, (v) => { it.buy = v; markDirty(); }),
        priceInput("Sell $", it.sell, (v) => { it.sell = v; markDirty(); }),
        h("button", { class: "btn btn-ghost btn-sm remove", type: "button", "aria-label": `Remove ${it.name}`, text: "×",
          onclick: () => { cat.items.splice(ii, 1); markDirty(); renderShop(); } })));
    });
    const newId = h("input", { class: "input", placeholder: "Item ID, e.g. diamond_block", "aria-label": "New item ID", autocapitalize: "off", spellcheck: "false" });
    items.append(h("div", { class: "eco-head" }, newId, h("button", {
      class: "btn btn-secondary btn-sm", type: "button", text: "Add item",
      onclick: () => {
        const id = newId.value.trim().toLowerCase().replace(/\s+/g, "_");
        if (!id) return;
        const full = id.includes(":") ? id : `minecraft:${id}`;
        cat.items.push({ id: full, name: full.split(":")[1].replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()), buy: 10, sell: null, icon: "" });
        markDirty(); renderShop();
      },
    })));
    const catName = h("input", { class: "input", value: cat.name, "aria-label": "Category name" });
    catName.addEventListener("input", () => { cat.name = catName.value; markDirty(); });
    items.prepend(h("div", { class: "eco-head" }, h("label", { class: "small text-3" }, "Category name", catName),
      h("button", { class: "btn btn-danger btn-sm", type: "button", text: "Delete category",
        onclick: () => { if (confirm(`Delete the category "${cat.name}" and its ${cat.items.length} items?`)) { ecoShop.categories.splice(ci, 1); markDirty(); renderShop(); } } })));
    const det = h("details", { class: "eco-cat", "data-i": String(ci) },
      h("summary", {}, cat.name || "Untitled", h("span", { class: "text-3", text: `${cat.items.length} items` })), items);
    if (open.has(String(ci))) det.open = true;
    box.append(det);
  });
  $("eco-save").disabled = !ecoDirty;
  $("eco-status").textContent = ecoDirty ? "Unsaved changes" : ecoData.custom ? `Last changed by ${ecoData.shopUpdated.by} on ${fmt(ecoData.shopUpdated.at)}` : "Using the built-in price list";
}

$("eco-add-cat").addEventListener("click", () => {
  const name = prompt("Name for the new category:");
  if (!name) return;
  ecoShop.categories.push({ id: "", name: name.slice(0, 32), icon: "", items: [] });
  markDirty(); renderShop();
  $("eco-shop").lastElementChild.open = true;
});
$("eco-save").addEventListener("click", async () => {
  $("eco-save").disabled = true;
  try {
    const res = await postJson("/api/mod/economy/shop", { shop: ecoShop });
    ecoDirty = false;
    toast(res.sent ? "Shop saved and sent to the server." : "Shop saved. It will be sent when the server is online.");
    loaders.economy();
  } catch (e) { toast(e.message); $("eco-save").disabled = false; }
});
$("eco-reset").addEventListener("click", () => openDialog({
  title: "Go back to the built-in prices?",
  body: h("p", { class: "text-2", text: "This replaces every category, item and price with the original GalaxySMP price list." }),
  actions: [{ label: "Cancel" }, {
    label: "Reset prices", kind: "danger",
    onClick: async () => { await postJson("/api/mod/economy/reset-shop", {}); ecoDirty = false; toast("Prices reset."); loaders.economy(); },
  }],
}));

// ---------- Help menu (Admins) ----------
let helpData = null;
let helpDirty = false;

function helpChanged() {
  helpDirty = true;
  $("help-save").disabled = false;
  $("help-status").textContent = "Unsaved changes";
}

function textInput(value, attrs, onInput) {
  const el = h(attrs.rows ? "textarea" : "input", { class: "input", ...attrs });
  el.value = value ?? "";
  el.addEventListener("input", () => { onInput(el.value); helpChanged(); });
  return el;
}

loaders.help = async () => {
  loadWelcome().catch((e) => toast(e.message));
  if (helpDirty) return;
  const data = await getJson("/api/mod/help");
  helpData = structuredClone(data.help);
  $("help-status").textContent = data.custom ? `Last changed by ${data.updated.by} on ${fmt(data.updated.at)}` : "Using the built-in text";
  renderHelp();
};

function renderHelp() {
  const info = $("help-info");
  info.replaceChildren(textInput(helpData.info, { rows: 9, "aria-label": "Server Information" }, (v) => { helpData.info = v; }));

  const rules = $("help-rules");
  rules.replaceChildren();
  helpData.rules.forEach((sec, i) => {
    rules.append(h("div", { class: "help-block" },
      h("div", { class: "eco-head" },
        h("label", { class: "small text-3" }, "Section title", textInput(sec.title, { maxlength: 60 }, (v) => { sec.title = v; })),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove", onclick: () => { helpData.rules.splice(i, 1); helpChanged(); renderHelp(); } })),
      h("label", { class: "small text-3" }, "Rules, one per line",
        textInput(sec.items.join("\n"), { rows: Math.min(8, sec.items.length + 2) }, (v) => { sec.items = v.split("\n").map((x) => x.trim()).filter(Boolean); }))));
  });

  const cmds = $("help-commands");
  cmds.replaceChildren();
  helpData.commands.forEach((c, i) => {
    const staff = h("input", { type: "checkbox", checked: c.staff });
    staff.addEventListener("change", () => { c.staff = staff.checked; helpChanged(); });
    cmds.append(h("div", { class: "help-cmd" },
      h("label", {}, "Command", textInput(c.command, { maxlength: 60, placeholder: "/tpa <player>" }, (v) => { c.command = v; })),
      h("label", {}, "What it does", textInput(c.description, { maxlength: 160 }, (v) => { c.description = v; })),
      h("label", {}, "Example", textInput(c.example, { maxlength: 80, placeholder: "/tpa Steve" }, (v) => { c.example = v; })),
      h("label", { class: "check" }, staff, "Staff only"),
      h("div", { class: "help-cmd-actions" },
        h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": "Move up", text: "↑", disabled: i === 0,
          onclick: () => { [helpData.commands[i - 1], helpData.commands[i]] = [helpData.commands[i], helpData.commands[i - 1]]; helpChanged(); renderHelp(); } }),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove", onclick: () => { helpData.commands.splice(i, 1); helpChanged(); renderHelp(); } }))));
  });
  $("help-save").disabled = !helpDirty;
}

$("help-add-rule").addEventListener("click", () => { helpData.rules.push({ title: `${helpData.rules.length + 1}. New section`, items: [] }); helpChanged(); renderHelp(); });
$("help-add-command").addEventListener("click", () => { helpData.commands.push({ command: "/", description: "", example: "", staff: false }); helpChanged(); renderHelp(); });
$("help-save").addEventListener("click", async () => {
  $("help-save").disabled = true;
  try {
    const res = await postJson("/api/mod/help/save", { help: helpData });
    helpDirty = false;
    toast(res.sent ? "Saved. Players see it in /guide right away." : "Saved. The server gets it when it's online.");
    loaders.help();
  } catch (e) { toast(e.message); $("help-save").disabled = false; }
});
$("help-reset").addEventListener("click", () => openDialog({
  title: "Go back to the built-in Help text?",
  body: h("p", { class: "text-2", text: "This replaces the Server Information, rules and commands with the original text." }),
  actions: [{ label: "Cancel" }, {
    label: "Reset", kind: "danger",
    onClick: async () => { await postJson("/api/mod/help/reset", {}); helpDirty = false; toast("Help menu reset."); loaders.help(); },
  }],
}));

// ---------- Welcome screen (inside the Help menu tab) ----------
let welcomeData = null;
let welcomeDirty = false;

function welcomeChanged() {
  welcomeDirty = true;
  $("welcome-save").disabled = false;
  $("welcome-status").textContent = "Unsaved changes";
}

function welcomeInput(value, attrs, onInput) {
  const el = h(attrs.rows ? "textarea" : "input", { class: "input", ...attrs });
  el.value = value ?? "";
  el.addEventListener("input", () => { onInput(el.value); welcomeChanged(); });
  return el;
}

async function loadWelcome() {
  if (welcomeDirty) return;
  const data = await getJson("/api/mod/welcome");
  welcomeData = structuredClone(data.welcome);
  $("welcome-status").textContent = data.custom ? `Last changed by ${data.updated.by} on ${fmt(data.updated.at)}` : "Using the built-in text";
  renderWelcome();
}

const SERVER_PICS = [["galaxysmp", "Wilderness Bound"], ["event", "Chaos Cubed"], ["bedwars", "Chaos Cubed (close-up)"], ["build", "Copper Age"], ["parkour", "The Sift"]];
const ACTIVITY_PICS = [["survival", "Survival (pickaxe)"], ["pvp", "PvP (sword)"], ["bedwars", "Bedwars (bed)"], ["build", "Building (bricks)"],
  ["event", "Event (star)"], ["parkour", "Parkour (boot)"], ["plots", "Plots (house)"], ["shop", "Shops & jobs (coin)"], ["pets", "Pets (paw)"], ["adventure", "Adventure (map)"]];
const JOIN_BLOCKS = [["grass", "Grass"], ["diamond", "Diamond"], ["gold", "Gold"], ["emerald", "Emerald"], ["netherite", "Netherite"], ["amethyst", "Amethyst"],
  ["lava", "Lava"], ["ice", "Ice"], ["galaxy", "Galaxy"], ["ender", "Ender"], ["rainbow", "Rainbow"]];
const SERVER_ACTIONS = [["play", "Play (main server)"], ["spawn", "Go to spawn"], ["warp", "Go to a warp"], ["minigames", "Open the Minigame Center"], ["sift", "Go to the Sift"], ["pvp", "Go to PvP"], ["soon", "Coming soon"]];

function welcomeSelect(options, value, onChange) {
  const el = h("select", { class: "input" }, ...options.map(([v, label]) => h("option", { value: v, text: label })));
  el.value = value;
  el.addEventListener("change", () => { onChange(el.value); welcomeChanged(); renderWelcome(); });
  return el;
}

// Activities: big picture cards under the server's description in the Main Menu (picture, name, subtitle, text)
function renderActivities(v) {
  v.activities ||= [];
  const box = h("div", { class: "stack", style: "gap:8px" }, h("div", { class: "small text-3" }, "Activities (picture cards under the description, up to 6)"));
  v.activities.forEach((a, k) => {
    const custom = !ACTIVITY_PICS.some(([key]) => key === a.pic);
    const preview = h("img", { class: "act-pic", alt: "", width: 48, height: 48, style: "image-rendering:pixelated;border-radius:6px;flex:none",
      src: custom ? a.pic : `/img/activities/${a.pic || "event"}.png` });
    box.append(h("div", { class: "help-block", style: "padding:10px" },
      h("div", { class: "srv-row" }, preview,
        h("div", { class: "stack", style: "gap:6px;flex:1;min-width:0" },
          h("label", { class: "small text-3" }, "Name", welcomeInput(a.title, { maxlength: 32, placeholder: "e.g. SkyWars" }, (x) => { a.title = x; })),
          h("label", { class: "small text-3" }, "Subtitle", welcomeInput(a.subtitle || "", { maxlength: 48, placeholder: "e.g. Strike it lucky!" }, (x) => { a.subtitle = x; })))),
      h("label", { class: "small text-3" }, "Text", welcomeInput(a.text || "", { maxlength: 140, rows: 2 }, (x) => { a.text = x; })),
      h("label", { class: "small text-3" }, "Picture",
        welcomeSelect([...ACTIVITY_PICS, ["custom", "My own picture (link)"]], custom ? "custom" : a.pic, (x) => { a.pic = x === "custom" ? "https://" : x; })),
      custom ? h("label", { class: "small text-3" }, "Picture link (https://..., a square picture works best)", welcomeInput(a.pic, { maxlength: 300 }, (x) => { a.pic = x; preview.src = x; })) : null,
      h("div", { class: "row-actions" },
        h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": "Move up", text: "↑", disabled: k === 0,
          onclick: () => { [v.activities[k - 1], v.activities[k]] = [v.activities[k], v.activities[k - 1]]; welcomeChanged(); renderWelcome(); } }),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove", onclick: () => { v.activities.splice(k, 1); welcomeChanged(); renderWelcome(); } }))));
  });
  box.append(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "+ Add activity", disabled: v.activities.length >= 6,
    onclick: () => { v.activities.push({ title: "New activity", subtitle: "", text: "", pic: "event" }); welcomeChanged(); renderWelcome(); } }));
  return box;
}

function renderServers() {
  const list = $("welcome-servers");
  list.replaceChildren();
  welcomeData.servers.forEach((v, i) => {
    const custom = !SERVER_PICS.some(([k]) => k === v.image);
    const preview = h("img", { class: "srv-pic", alt: "", src: custom ? v.image : `/img/servers/${v.image}.png` });
    const on = h("input", { type: "checkbox", checked: v.enabled !== false });
    on.addEventListener("change", () => { v.enabled = on.checked; welcomeChanged(); });
    list.append(h("div", { class: "help-block" },
      h("div", { class: "srv-row" }, preview,
        h("div", { class: "stack", style: "gap:6px;flex:1;min-width:0" },
          h("label", { class: "small text-3" }, "Name", welcomeInput(v.name, { maxlength: 32 }, (x) => { v.name = x; })),
          h("label", { class: "small text-3" }, "Description", welcomeInput(v.description, { maxlength: 90 }, (x) => { v.description = x; })))),
      renderActivities(v),
      h("label", { class: "small text-3" }, "Picture",
        welcomeSelect([...SERVER_PICS, ["custom", "My own picture (link)"]], custom ? "custom" : v.image, (x) => { v.image = x === "custom" ? "https://" : x; })),
      custom ? h("label", { class: "small text-3" }, "Picture link (https://..., a wide picture works best)", welcomeInput(v.image, { maxlength: 300 }, (x) => { v.image = x; preview.src = x; })) : null,
      h("label", { class: "small text-3" }, "When picked", welcomeSelect(SERVER_ACTIONS, v.action || "play", (x) => { v.action = x; })),
      h("label", { class: "small text-3" }, "Joining animation block", welcomeSelect(JOIN_BLOCKS, v.anim || "grass", (x) => { v.anim = x; })),
      h("label", { class: "small text-3" }, "Name shown while joining (e.g. EventSMP)", welcomeInput(v.joinName || v.name, { maxlength: 24 }, (x) => { v.joinName = x; })),
      h("label", { class: "check" }, (() => { const c = h("input", { type: "checkbox", checked: Boolean(v.odds) }); c.addEventListener("change", () => { v.odds = c.checked; welcomeChanged(); }); return c; })(),
        "Rare blocks sometimes (the website's loading screen odds)"),
      v.action === "warp" ? h("label", { class: "small text-3" }, "Warp name", welcomeInput(v.warp, { maxlength: 16, placeholder: "e.g. EventArena" }, (x) => { v.warp = x; })) : null,
      h("div", { class: "eco-head" },
        h("label", { class: "check" }, on, "Shown"),
        h("div", { class: "row-actions" },
          h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": "Move up", text: "↑", disabled: i === 0,
            onclick: () => { [welcomeData.servers[i - 1], welcomeData.servers[i]] = [welcomeData.servers[i], welcomeData.servers[i - 1]]; welcomeChanged(); renderWelcome(); } }),
          h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove", onclick: () => { welcomeData.servers.splice(i, 1); welcomeChanged(); renderWelcome(); } })))));
  });
  $("welcome-add-server").disabled = welcomeData.servers.length >= 10;
}

function renderWelcome() {
  $("welcome-enabled").checked = welcomeData.enabled !== false;
  welcomeData.servers ||= [];
  welcomeData.splashes ||= welcomeData.splash ? [welcomeData.splash] : [];
  $("welcome-splash").replaceChildren(welcomeInput(welcomeData.splashes.join("\n"), { rows: 5, placeholder: "Now with penguins!\nAlso try Bedwars!" },
    (v) => { welcomeData.splashes = v.split("\n").map((x) => x.trim()).filter(Boolean); }));
  renderServers();
  $("welcome-intro").replaceChildren(welcomeInput(welcomeData.intro, { rows: 4, maxlength: 1200, "aria-label": "How to Play overview" }, (v) => { welcomeData.intro = v; }));
  const list = $("welcome-tabs");
  list.replaceChildren();
  welcomeData.tabs.forEach((t, i) => {
    list.append(h("div", { class: "help-block" },
      h("div", { class: "eco-head" },
        h("label", { class: "small text-3" }, "Tab name", welcomeInput(t.title, { maxlength: 24 }, (v) => { t.title = v; })),
        h("div", { class: "row-actions" },
          h("button", { class: "btn btn-ghost btn-sm", type: "button", "aria-label": "Move up", text: "↑", disabled: i === 0,
            onclick: () => { [welcomeData.tabs[i - 1], welcomeData.tabs[i]] = [welcomeData.tabs[i], welcomeData.tabs[i - 1]]; welcomeChanged(); renderWelcome(); } }),
          h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove", onclick: () => { welcomeData.tabs.splice(i, 1); welcomeChanged(); renderWelcome(); } }))),
      h("label", { class: "small text-3" }, "Text", welcomeInput(t.text, { rows: 5, maxlength: 1500 }, (v) => { t.text = v; }))));
  });
  $("welcome-add-tab").disabled = welcomeData.tabs.length >= 8;
  $("welcome-save").disabled = !welcomeDirty;
}

$("welcome-enabled").addEventListener("change", () => { welcomeData.enabled = $("welcome-enabled").checked; welcomeChanged(); });
$("welcome-add-server").addEventListener("click", () => { welcomeData.servers.push({ name: "New Event", description: "", tags: "", activities: [{ title: "Event", subtitle: "", text: "", pic: "event" }], image: "event", action: "soon", warp: "", enabled: true, anim: "galaxy", odds: false, joinName: "" }); welcomeChanged(); renderWelcome(); });
$("welcome-add-tab").addEventListener("click", () => { welcomeData.tabs.push({ title: "New tab", text: "" }); welcomeChanged(); renderWelcome(); });
$("welcome-save").addEventListener("click", async () => {
  $("welcome-save").disabled = true;
  try {
    const res = await postJson("/api/mod/welcome/save", { welcome: welcomeData });
    welcomeDirty = false;
    toast(res.sent ? "Saved. Players see it the next time they join." : "Saved. The server gets it when it's online.");
    loadWelcome();
  } catch (e) { toast(e.message); $("welcome-save").disabled = false; }
});
$("welcome-reset").addEventListener("click", () => openDialog({
  title: "Go back to the built-in join screen?",
  body: h("p", { class: "text-2", text: "This replaces the splash lines, servers and How to Play tabs with the original ones." }),
  actions: [{ label: "Cancel" }, {
    label: "Reset", kind: "danger",
    onClick: async () => { await postJson("/api/mod/welcome/reset", {}); welcomeDirty = false; toast("Join screen reset."); loadWelcome(); },
  }],
}));

// ---------- Start ----------
(async () => {
  let user = null;
  try { user = (await getJson("/api/me")).user; } catch { /* signed out */ }
  if (!user || user.role.power < 50) {
    $("staff-intro").textContent = "";
    $("staff-denied").hidden = false;
    return;
  }
  me = user;
  power = user.role.power;
  // what this person's ranks allow (the owner can do everything)
  const has = (k) => Boolean(user.owner || (user.perms || []).includes(k));
  const TAB_PERMS = { ranks: "manage_ranks", economy: "manage_economy", badges: "manage_badges", promos: "promo_codes", help: "help_menu", emoji: "custom_emoji", rooms: "voice_rooms",
    tickets: "answer_tickets", appeals: "review_appeals", reports: "handle_reports", plotphotos: "remove_pictures" };
  let summary = {};
  try { summary = await getJson("/api/mod/summary"); } catch { /* use defaults */ }
  const panelName = summary.panel || (power >= 100 ? "Admin Panel" : "Staff Panel");
  $("panel-title").textContent = panelName;
  document.title = `${panelName} · GalaxySMP`;
  $("staff-intro").textContent = `Signed in as ${user.username}. ${summary.owner ? "You have full control of everything here." : "You see the tools your rank's permissions allow."}`;
  $("staff-app").hidden = false;
  setBadge("tickets", summary.openTickets);
  setBadge("economy", summary.decisions);
  setupPanel({ loaders, power, owner: Boolean(summary.owner), selectTab, toast, setBadge });
  setupAppeals({ loaders, toast, setBadge });
  if (has("promo_codes")) setupPromos({ loaders, toast });
  if (has("custom_emoji")) setupEmoji({ loaders, toast });
  if (has("voice_rooms")) setupRooms({ loaders, toast });
  if (has("remove_pictures")) setupPlotPhotos({ loaders, toast });
  if (has("moderate_streams")) import("/js/streams-panel.js").then((m) => m.setupStreamsMod({ loaders, toast })).catch(() => {});
  if (has("manage_badges")) setupBadges({ loaders, toast });
  if (summary.owner) {
    setupPayments({ loaders });
    setupJoins({ loaders, toast, setBadge });
    setupPartners({ loaders, toast, setBadge });
    document.querySelector('[data-tab="joins"]').hidden = false;
    setupServerControl({ loaders, toast });
    document.querySelector('[data-tab="serverctl"]').hidden = false;
    setupMyPresence({ toast });
    document.querySelector('[data-tab="payments"]').hidden = false;
  }
  let start = location.hash.slice(1).split("/")[0];
  for (const [tab, perm] of Object.entries(TAB_PERMS)) {
    const t = document.querySelector(`[data-tab="${tab}"]`);
    if (t) t.hidden = !has(perm);
  }
  if (start === "members") { start = "players"; history.replaceState(null, "", "#players"); } // old link: Members is one tab now
  const allowed = ["overview", "players", "words", "audit", ...(summary.owner ? ["dms", "payments", "joins", "serverctl"] : []), ...Object.keys(TAB_PERMS).filter((t) => has(TAB_PERMS[t]))];
  selectTab(allowed.includes(start) ? start : "overview");
})();
