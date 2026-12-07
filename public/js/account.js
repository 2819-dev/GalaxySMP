// Account (settings): profile, notifications, subscription, purchases & payments, security, privacy.
import { toast, iconEl, isInstalled, setSkin, setTheme, themePref, calmPref, calmOn, setCalm } from "/js/site.js";
import { faceSvg } from "/js/face.js";
import { moneyDollars } from "/js/money.js";
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { rankTag } from "/js/rank-paint.js";
import { enableNotifications, disableNotifications, pushSupported } from "/js/notify.js";

const $ = (id) => document.getElementById(id);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" }) : "–");
const money = (n) => (n == null ? "–" : moneyDollars(n));
const usd = (n) => `$${Number(n).toFixed(2)}`;
let data = null;

const card = (title, desc, ...body) => h("section", { class: "panel acc-card" },
  h("div", { class: "acc-card-head" }, h("h2", { text: title }), desc ? h("p", { class: "text-3 small", text: desc }) : null), ...body);
const row = (label, value) => h("div", { class: "acc-row" }, h("span", { class: "acc-row-label", text: label }), value instanceof Node ? value : h("span", { text: String(value) }));

// ---------- sections ----------
// Edit profile: bio, what you like to play and your profile color (shown on your profile and profile card)
function editProfileCard() {
  const soc = data.social || { bio: "", interests: [], color: null };
  const wrap = h("div", {}, h("p", { class: "text-3", style: "margin:0", text: "Loading…" }));
  fetch("/api/onboarding", { credentials: "same-origin" }).then((r) => r.json()).then((d) => {
    let picked = new Set(soc.interests);
    let color = soc.color || d.colors[0];
    const bio = h("textarea", { class: "input", id: "acc-bio", rows: 3, maxlength: 120, placeholder: "e.g. I love building castles and taming wolves!" });
    bio.value = soc.bio || "";
    const chips = h("div", { class: "ob-chips" }, d.interests.map((it) => {
      const b = h("button", { class: "ob-chip", type: "button", "aria-pressed": String(picked.has(it.id)), text: it.name });
      b.addEventListener("click", () => { picked.has(it.id) ? picked.delete(it.id) : picked.add(it.id); b.setAttribute("aria-pressed", String(picked.has(it.id))); });
      return b;
    }));
    const colors = h("div", { class: "ob-colors", role: "radiogroup", "aria-label": "Profile color" });
    const drawColors = () => colors.replaceChildren(...d.colors.map((c) => {
      const b = h("button", { class: "ob-color", type: "button", role: "radio", "aria-checked": String(color === c), "aria-label": c, style: `--c:${c}` });
      b.addEventListener("click", () => { color = c; drawColors(); });
      return b;
    }));
    drawColors();
    const save = h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Save profile" });
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        await postJson("/api/account/profile", { bio: bio.value, interests: [...picked], color });
        data.social = { bio: bio.value.trim(), interests: [...picked], color };
        toast("Profile saved.");
      } catch (e) { toast(e.message); }
      save.disabled = false;
    });
    wrap.replaceChildren(
      h("div", { class: "field" }, h("label", { class: "field-label", for: "acc-bio", text: "About you" }), bio,
        h("p", { class: "hint", text: "Shown on your profile. Don't share where you live, your school or your phone number." })),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "What you like to play" }), chips),
      h("div", { class: "field" }, h("span", { class: "field-label", text: "Profile color" }), colors),
      h("div", { class: "acc-card-foot" }, save, h("a", { class: "btn btn-ghost btn-sm", href: `/player/${encodeURIComponent(data.profile.username)}`, text: "See my profile" })));
  }).catch(() => {});
  return card("Edit profile", "What people see on your profile card and full profile.", wrap);
}

// Profile banner (Galaxy+ and Galaxy Pro+) and your own profile picture (Galaxy Pro+).
function picturesCard() {
  const wrap = h("div", { class: "stack", style: "gap:16px" }, h("p", { class: "text-3", style: "margin:0", text: "Loading…" }));
  const pick = (opts, done) => {
    const f = h("input", { type: "file", accept: "image/*", hidden: true });
    f.addEventListener("change", async () => {
      if (!f.files[0]) return;
      try {
        const { shrink } = await import("/js/community-extra.js");
        const img = await shrink(f.files[0], opts);
        await done({ mime: img.mime, data: img.data, width: img.width, height: img.height });
      } catch (e) { toast(e.message); }
    });
    document.body.append(f);
    f.click();
    setTimeout(() => f.remove(), 60000);
  };
  async function draw() {
    let r;
    try { r = await getJson("/api/uploads/rights"); } catch (e) { wrap.replaceChildren(h("p", { class: "text-3", text: e.message })); return; }
    const upsell = (text) => h("p", { class: "text-3 small", style: "margin:0" }, text, " ", h("a", { href: "/store", text: "See plans" }));
    const preview = h("div", { class: "acc-banner" });
    if (r.bannerUrl) preview.style.backgroundImage = `url("${r.bannerUrl}")`;
    const bannerBlock = h("div", { class: "field" }, h("span", { class: "field-label", text: "Profile banner" }), preview,
      r.banner ? h("div", { class: "cx-row" },
        h("button", { class: "btn btn-secondary btn-sm", type: "button", text: r.bannerUrl ? "Change banner" : "Upload banner", onclick: () => pick({ max: 1500, aspect: 3, limit: 600 * 1024 }, async (image) => {
          await postJson("/api/account/banner", { image }); toast("Banner saved."); draw();
        }) }),
        r.bannerUrl ? h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Remove", onclick: async () => { await postJson("/api/account/banner", { remove: true }); toast("Banner removed."); draw(); } }) : null)
        : r.blocked ? h("p", { class: "text-3 small", text: "Staff turned off picture uploads for your account." }) : upsell("Banners are a Galaxy+ and Galaxy Pro+ perk."));
    const SRC = [["auto", "Automatic (Minecraft head, or Xbox picture)"], ["xbox", "My Xbox picture"], ["head", "My Minecraft head"], ["custom", "My own picture"]];
    const picBlock = h("div", { class: "field" }, h("span", { class: "field-label", text: "Profile picture" }),
      !r.linked ? h("p", { class: "text-3 small", style: "margin:0", text: "Link your Minecraft account first." }) : h("div", { class: "cx-row" },
        ...SRC.filter(([k]) => k !== "custom" || r.hasPicture).map(([k, label]) => h("button", { class: `btn btn-sm ${r.picSource === k ? "btn-primary" : "btn-ghost"}`, type: "button", text: label,
          onclick: async () => { try { await postJson("/api/account/picture", { source: k }); toast("Picture updated."); location.reload(); } catch (e) { toast(e.message); } } }))),
      r.linked && r.picture ? h("div", {}, h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Upload my own picture", onclick: () => pick({ max: 400, aspect: 1, limit: 280 * 1024 }, async (image) => {
        await postJson("/api/account/picture", { image }); toast("Profile picture saved."); location.reload();
      }) })) : r.linked && !r.blocked ? upsell("Uploading your own profile picture is a Galaxy Pro+ perk.") : null);
    wrap.replaceChildren(bannerBlock, picBlock);
  }
  draw();
  return card("Pictures", "Your banner shows at the top of your profile and profile card. Pictures must follow the rules: staff can remove them.", wrap);
}

// Custom status (Galaxy Pro+): shown on your profile card instead of your game or Xbox activity.
function statusCard() {
  const box = h("section", { class: "panel acc-card" }, h("p", { class: "text-3", text: "Loading…" }));
  import("/js/presence-panel.js").then(({ setupMyPresence }) => setupMyPresence({ toast, box, locked: () => {
    box.replaceChildren(h("div", { class: "acc-card-head" }, h("h2", { text: "Custom status" }),
      h("p", { class: "text-3 small", text: "Show what you're up to on your profile card, like Discord's rich presence: \"Building the new spawn\", with an icon and a timer." })),
      h("p", { class: "text-2", style: "margin:0" }, "A ", h("b", { text: "Galaxy Pro+" }), " perk. ", h("a", { href: "/store", text: "See plans" }), "."));
  } }));
  return box;
}

// Invite friends: your link, who joined with it, and (in your first week) who invited you.
function inviteCard() {
  const body = h("div", { class: "stack", style: "gap:10px" }, h("p", { class: "text-3", text: "Loading…" }));
  const box = card("Invite friends", null, body);
  box.id = "invite";
  getJson("/api/referrals").then((d) => {
    const link = h("input", { class: "input", id: "invite-link", readonly: true, value: d.link });
    const copy = h("button", { class: "btn btn-primary btn-sm", type: "button" }, iconEl("copy"), "Copy");
    copy.addEventListener("click", async () => {
      try {
        if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: "Join me on GalaxySMP", url: d.link });
        else { await navigator.clipboard.writeText(d.link); toast("Invite link copied."); }
      } catch { /* cancelled */ }
    });
    const parts = [
      h("p", { class: "text-2", style: "margin:0" }, `Your link opens the "Request to join" page: friends still ask to join and wait for the owner to approve them. When an approved friend makes an account and plays for ${d.rewards.hours} hour, you get `,
        h("b", { text: `${moneyDollars(d.rewards.inviter / 100)} and a Rare Pack` }), " and they get ", h("b", { text: `${moneyDollars(d.rewards.friend / 100)}, a Tool Pack and a Food Pack` }), ` in game. Invite ${d.rewards.badgeAt} friends who play to earn the Recruiter badge.`),
      h("div", { class: "acc-invite" }, link, copy),
      h("div", { class: "acc-invite-stats" },
        h("div", {}, h("b", { text: String(d.friends.length) }), h("span", { class: "text-3 small", text: "joined with your link" })),
        h("div", {}, h("b", { text: String(d.qualified) }), h("span", { class: "text-3 small", text: "played their first hour" })),
        h("div", {}, h("b", { text: d.badge ? "Earned ✓" : `${Math.max(0, d.rewards.badgeAt - d.qualified)} to go` }), h("span", { class: "text-3 small", text: "Recruiter badge" }))),
    ];
    if (d.friends.length) parts.push(h("div", { class: "stack", style: "gap:4px" }, ...d.friends.slice(0, 20).map((f) =>
      row(f.name, f.done ? "Played 1 hour ✓" : `${f.minutes} of 60 min played`))));
    if (d.invitedBy) parts.push(h("p", { class: "text-3 small", style: "margin:0", text: `You were invited by ${d.invitedBy}.` }));
    else if (d.canSetInviter) {
      const who = h("input", { class: "input", id: "inviter-name", maxlength: 32, placeholder: "Their name" });
      const save = h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Save" });
      save.addEventListener("click", async () => {
        try { const r = await postJson("/api/referrals/inviter", { name: who.value }); toast(r.message); box.replaceWith(inviteCard()); } catch (e) { toast(e.message); }
      });
      parts.push(h("div", { class: "stack", style: "gap:6px" }, h("span", { class: "text-3 small", text: "Did a friend invite you? Tell us who (only in your first week):" }), h("div", { class: "acc-invite" }, who, save)));
    }
    body.replaceChildren(...parts);
  }).catch((e) => body.replaceChildren(h("p", { class: "text-3", text: e.message })));
  return box;
}

const SECTIONS = {
  // Looks unlocked in the Season Pass: website theme, profile title and profile frame
  async looks() {
    const d = await getJson("/api/looks");
    const p = data.profile;
    const pick = async (kind, item, btn) => {
      try {
        await postJson("/api/looks", { kind, item });
        d.chosen[kind] = item;
        if (kind === "theme") setSkin(item);
        btn.parentElement.querySelectorAll(".lk-opt").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        toast(item ? "Saved." : "Back to the default.");
      } catch (e) { toast(e.message); }
    };
    const opt = (kind, item, label, visual, sub) => {
      const b = h("button", { class: "lk-opt", type: "button", "aria-pressed": String((d.chosen[kind] || null) === item) }, visual, h("span", { text: label }), sub ? h("span", { class: "lk-sub", text: sub }) : null);
      b.addEventListener("click", () => pick(kind, item, b));
      return b;
    };
    const lockedOf = (kind) => d.locked.filter((l) => l.kind === kind).map((l) =>
      h("div", { class: "lk-opt locked", title: `Season Pass tier ${l.tier}${l.track === "pro" ? " (Pro+ track)" : ""}` }, iconEl("lock"), h("span", { text: l.name }), h("span", { class: "lk-sub", text: `Tier ${l.tier}${l.track === "pro" ? " · Pro+" : ""}` })));
    const swatch = (c) => { const s = h("span", { class: "lk-swatch" }); s.style.background = c ? `linear-gradient(135deg, ${c[0]} 0 35%, ${c[1]} 35% 70%, ${c[2]} 70%)` : "linear-gradient(135deg, #0a0c1b 0 35%, #2457eb 35% 70%, #4febfd 70%)"; return s; };
    const faceImg = (frame) => { const w = h("span", { class: `lf${frame ? ` lf-${frame}` : ""}`, style: "display:inline-flex" }); const i = h("img", { class: "lk-face", alt: "" }); i.src = p.head || faceSvg(p.username); w.append(i); return w; };
    const modes = h("div", { class: "fr-tabs ap-modes", role: "radiogroup", "aria-label": "Light or dark" });
    const drawModes = () => modes.replaceChildren(...[["auto", "Auto", "contrast"], ["light", "Light", "sun"], ["dark", "Dark", "moon"]].map(([k, label, ic]) => {
      const b = h("button", { class: "fr-tab", type: "button", role: "radio", "aria-checked": String(themePref() === k), "aria-selected": String(themePref() === k) }, iconEl(ic), label);
      b.addEventListener("click", () => { setTheme(k); drawModes(); });
      return b;
    }));
    drawModes();
    // Easy on the eyes: the calm version of the site (Auto turns it on when the device asks for less motion)
    const calmNote = h("p", { class: "text-3 small", style: "margin:0", "aria-live": "polite" });
    const calm = h("div", { class: "fr-tabs ap-modes", role: "radiogroup", "aria-label": "Easy on the eyes" });
    const drawCalm = () => {
      const now = calmPref();
      calm.replaceChildren(...[["auto", "Auto", "contrast"], ["1", "On", "moon"], ["0", "Off", "sun"]].map(([k, label, ic]) => {
        const b = h("button", { class: "fr-tab", type: "button", role: "radio", "aria-checked": String(now === k), "aria-selected": String(now === k) }, iconEl(ic), label);
        b.addEventListener("click", () => { setCalm(k); drawCalm(); toast(calmOn() ? "Easy on the eyes is on." : "Easy on the eyes is off."); });
        return b;
      }));
      calmNote.textContent = calmOn() ? "Easy on the eyes is on right now." : "Easy on the eyes is off right now.";
    };
    drawCalm();
    return [
      card("Light or dark", "Auto follows your device's setting. Saved on this device.", modes),
      card("Easy on the eyes", "A calmer site: nothing moves or flashes, the starry sky is dimmer, glows are gone and bright colors and text are softer. Auto turns it on if your device is set to reduce motion. Saved on this device.", calm, calmNote),
      card("Website theme", "Changes the colors of galaxymc.us for you, on every device you sign in on. Works with light and dark mode.",
        h("div", { class: "lk-row" }, opt("theme", null, "Galaxy", swatch(null), "Default"), ...d.themes.map((t) => opt("theme", t.id, t.name, swatch(t.colors), t.animated ? "Animated" : null)), ...lockedOf("theme"))),
      card("Profile title", "Shows under your name on your profile and profile card.",
        h("div", { class: "lk-row" }, opt("title", null, "No title", h("span", { class: "lk-swatch", style: "display:grid;place-items:center;background:var(--surface-3)" }, "–")), ...d.titles.map((t) => opt("title", t.id, t.name, h("span", { class: "look-title", text: t.name }))), ...lockedOf("title"))),
      card("Profile frame", "A border around your picture on your profile and profile card.",
        h("div", { class: "lk-row" }, opt("frame", null, "No frame", faceImg(null)), ...d.frames.map((f) => opt("frame", f.id, f.name, faceImg(f.id), f.animated ? "Animated" : null)), ...lockedOf("frame"))),
      h("p", { class: "text-3 small", style: "margin:0" }, "Unlock more by playing and claiming rewards in the ", h("a", { href: "/season", text: "Season Pass" }), ". The best ones are on the Galaxy Pro+ track."),
    ];
  },
  profile() {
    const p = data.profile;
    const ck = h("div");
    import("/js/checklist.js").then(async ({ checklistCard }) => { const c = await checklistCard(); if (c) ck.replaceWith(c); }).catch(() => {});
    const face = h("img", { class: "acc-face", alt: "", width: 72, height: 72 });
    face.src = p.head || faceSvg(p.username);
    face.addEventListener("error", () => { face.src = faceSvg(p.username); }, { once: true });
    return [
      ck,
      h("section", { class: "panel acc-hero" }, face,
        h("div", { class: "acc-hero-main" },
          h("h2", { text: p.username }),
          h("div", { class: "acc-hero-tags" }, p.rank ? rankTag(p.rank) : h("span", { class: "text-3 small", text: "No rank" }),
            p.inGame ? h("span", { class: "acc-badge ok", text: "Playing now" }) : null),
          h("div", { class: "acc-hero-actions" },
            h("a", { class: "btn btn-secondary btn-sm", href: `/player/${encodeURIComponent(p.username)}`, text: "View full profile" }),
            h("a", { class: "btn btn-ghost btn-sm", href: "/community", text: "Open community" })))),
      card("Details", null,
        row("Minecraft name", p.gamertag || p.username),
        row("Edition", p.platform === "bedrock" ? "Bedrock" : "Java"),
        row("Member since", fmtDate(p.joined)),
        row("Money", money(p.money)),
        row("Time played", `${p.playtimeH} hours`),
        row("Daily streak", `${p.streak} day${p.streak === 1 ? "" : "s"}`),
        row("Last in game", p.inGame ? "Now" : fmtDate(p.lastSeen)),
        p.mutedUntil ? row("Chat", `Muted until ${new Date(p.mutedUntil).toLocaleString()}`) : null),
      h("p", { class: "text-3 small", text: "Your profile picture is your Minecraft head (or your Xbox picture until your head arrives). Your name and rank come from the game." }),
      statusCard(),
      inviteCard(),
      picturesCard(),
      editProfileCard(),
    ];
  },

  async notifications() {
    const s = await getJson("/api/notify");
    const sub = pushSupported() ? await navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).catch(() => null) : null;
    let on = Boolean(sub) && Notification.permission === "granted";
    const status = h("p", { class: "text-2", style: "margin:0" });
    const toggle = h("button", { class: "btn btn-sm", type: "button" });
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const paint = () => {
      status.textContent = on ? "Notifications are on for this device."
        : !pushSupported() && ios && !isInstalled() ? "On iPhone and iPad, add GalaxySMP to your Home Screen first, then turn notifications on in the app."
        : !pushSupported() ? "This browser can't show notifications." : "Notifications are off on this device.";
      toggle.textContent = on ? "Turn off on this device" : "Turn on for this device";
      toggle.className = `btn btn-sm ${on ? "btn-secondary" : "btn-primary"}`;
    };
    paint();
    toggle.addEventListener("click", async () => {
      toggle.disabled = true;
      try {
        if (on) { await disableNotifications(); on = false; toast("Notifications turned off on this device."); }
        else { on = await enableNotifications(); if (on) postJson("/api/notify/test", {}).catch(() => {}); }
      } catch (e) { toast(e.message); }
      paint();
      toggle.disabled = false;
    });
    const prefs = { ...s.prefs };
    const save = h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Save preferences", disabled: true });
    const switches = Object.entries(s.kinds).map(([k, v]) => {
      const box = h("input", { type: "checkbox", class: "acc-switch", checked: prefs[k], "aria-label": v.name });
      box.addEventListener("change", () => { prefs[k] = box.checked; save.disabled = false; });
      return h("label", { class: "np-row" }, h("span", { class: "np-text" }, h("b", { text: v.name }), h("span", { class: "text-3 small", text: v.hint })), box);
    });
    save.addEventListener("click", async () => {
      save.disabled = true;
      try { await postJson("/api/notify/prefs", { prefs }); toast("Notification preferences saved."); } catch (e) { toast(e.message); save.disabled = false; }
    });
    // how long the bell keeps notifications
    const keep = h("select", { class: "input", id: "np-keep", "aria-label": "Keep notifications for" },
      ...s.keepOptions.map((o) => h("option", { value: o.key, text: o.name, selected: o.key === s.keep })));
    keep.value = s.keep;
    keep.addEventListener("change", async () => {
      try { await postJson("/api/notify/prefs", { keep: keep.value }); toast("Saved. The bell now keeps: " + keep.options[keep.selectedIndex].text.toLowerCase() + "."); }
      catch (e) { toast(e.message); }
    });
    return [
      card("Notification history", "How long the bell at the top of the page keeps your notifications. Older ones are deleted.",
        h("label", { class: "np-row np-keep" }, h("span", { class: "np-text" }, h("b", { text: "Keep notifications for" }),
          h("span", { class: "text-3 small", text: "\"Only unread\" deletes each notification as soon as you've read it." })), keep)),
      card("This device", s.devices ? `${s.devices} device${s.devices === 1 ? "" : "s"} with notifications on.` : null,
        h("div", { class: "np-device" }, iconEl("bell"), h("div", { class: "np-device-text" }, status), toggle)),
      card("Notification preferences", "What you're notified about, on every device.", h("div", { class: "np-list" }, switches), h("div", { class: "acc-card-foot" }, save)),
    ];
  },

  subscription() {
    const s = data.subscription;
    const paid = s.plan !== "free";
    return [
      h("section", { class: `panel acc-plan plan-${s.plan}` },
        h("div", {}, h("span", { class: "eyebrow", text: "Current plan" }), h("h2", { text: s.name }),
          h("p", { class: "text-2 small", style: "margin:4px 0 0", text: paid ? (s.expires ? `Active until ${fmtDate(s.expires)}` : "Active (no end date)") + ` · ${usd(s.price)}/month + ${moneyDollars(s.gameCost)} in-game` : "Free forever. Upgrade any time for more plots, homes and cosmetics." })),
        h("a", { class: `btn ${paid ? "btn-secondary" : "btn-primary"}`, href: "/store#subscriptions", text: paid ? "Change plan" : "See plans" })),
      card("What your plan includes", null, h("ul", { class: "plan-perks", style: "margin:0" }, s.perks.map((p) => h("li", { text: p })))),
      card("Extras you own", null,
        row("Extra plots", String(s.extraPlots)),
        row("Extra shop plots", String(s.extraShopPlots)),
        row("Cosmetics", s.cosmetics.length ? s.cosmetics.join(", ") : "None yet"),
        row("Night Vision", s.nightVisionUntil ? `Until ${new Date(s.nightVisionUntil).toLocaleString()}` : "Off"),
        h("div", { class: "acc-card-foot" }, h("a", { class: "btn btn-secondary btn-sm", href: "/store#shop", text: "Browse the Shop" }),
          h("span", { class: "text-3 small", text: "Pick cosmetics in game with /cosmetics." }))),
    ];
  },

  purchases() {
    const list = data.orders.length
      ? h("div", { class: "acc-table" }, data.orders.map((o) => h("div", { class: "acc-order" },
        h("div", {}, h("b", { text: o.item }), o.option ? h("span", { class: "text-3 small", text: ` · ${o.option}` }) : null),
        h("span", { class: "text-3 small", text: o.source === "payment" ? `${usd(o.price)} by card` : o.source === "credits" ? `${usd(o.price)} in credits` : o.source === "promo" ? "Free with a promo code" : "Gift from staff" }),
        h("time", { class: "text-3 small", text: fmtDate(o.at) }))))
      : h("p", { class: "text-3", style: "margin:0", text: "No purchases yet." });
    return [
      card("Galaxy Credits", "Your Store balance. Top up once, then buy things in one tap.",
        h("div", { class: "acc-credits" },
          h("div", {}, h("span", { class: "text-3 small", text: "Balance" }), h("b", { class: "acc-credits-amount", text: usd(data.credits?.balance || 0) })),
          h("a", { class: "btn btn-primary btn-sm", href: "/store#credits", text: "Top up" })),
        data.credits?.history?.length
          ? h("div", { class: "acc-table", style: "margin-top:12px" }, data.credits.history.map((c) => h("div", { class: "acc-order" },
            h("div", {}, h("b", { text: ({ topup: "Top-up", purchase: "Bought", gift_in: "Gift received", gift_out: "Gift sent", refund: "Refund", staff: "From staff" })[c.reason] || c.reason }), c.detail ? h("span", { class: "text-3 small", text: ` · ${c.detail}` }) : null),
            h("span", { class: `small ${c.amount >= 0 ? "acc-plus" : "text-3"}`, text: `${c.amount >= 0 ? "+" : "-"}${usd(Math.abs(c.amount))}` }),
            h("time", { class: "text-3 small", text: fmtDate(c.at) }))))
          : h("p", { class: "text-3", style: "margin:12px 0 0", text: "No credit activity yet." }),
        h("p", { class: "text-3 small", style: "margin:12px 0 0", text: "Card payments are handled by Stripe on its own secure page; we never see your card. Need a refund? Open a support ticket." })),
      card("Purchase history", "Everything you've bought or been given from the Store.", list),
    ];
  },

  security() {
    const cur = h("input", { class: "input", id: "pw-current", type: "password", autocomplete: "current-password" });
    const next = h("input", { class: "input", id: "pw-new", type: "password", autocomplete: "new-password", minlength: 8 });
    const again = h("input", { class: "input", id: "pw-again", type: "password", autocomplete: "new-password" });
    const err = h("p", { class: "form-error", role: "alert" });
    const btn = h("button", { class: "btn btn-primary", type: "submit", text: "Change password" });
    const form = h("form", { class: "form", style: "max-width:420px" },
      field("Current password", cur), field("New password", next, "At least 8 characters, and not your username."), field("New password again", again), err, btn);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.textContent = "";
      if (next.value !== again.value) { err.textContent = "The new passwords don't match."; return; }
      btn.disabled = true;
      try {
        await postJson("/api/account/password", { current: cur.value, next: next.value });
        form.reset();
        toast("Password changed. Other devices were signed out.");
      } catch (e2) { err.textContent = e2.message; }
      btn.disabled = false;
    });
    return [
      card("Password", "Use it to sign in on galaxymc.us. Forgot it? Make a new account code in game with /link to set a new one.", form),
      twoStepCard(),
      devicesCard(),
    ];
  },

  privacy() {
    const blocked = data.blocked.length
      ? h("div", { class: "acc-table" }, data.blocked.map((b) => h("div", { class: "acc-order" }, h("b", { text: b.username }),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Unblock", onclick: async () => {
          await postJson(`/api/dm/block/${b.id}`, { blocked: false }).catch((e) => toast(e.message));
          toast(`Unblocked ${b.username}.`);
          load("privacy");
        } }))))
      : h("p", { class: "text-3", style: "margin:0", text: "You haven't blocked anyone. Block someone from your conversation with them in Direct Messages." });
    const realName = data.realName ? (() => {
      const box = h("input", { type: "checkbox", id: "acc-rn-hide" });
      box.checked = data.realNameHidden;
      const status = h("p", { class: "text-3 small", style: "margin:8px 0 0" });
      const say = () => { status.textContent = box.checked ? "Only you and staff can see your real name." : "Everyone in the community can see your real name on your profile."; };
      say();
      box.addEventListener("change", async () => {
        try {
          await postJson("/api/account/real-name", { hidden: box.checked });
          data.realNameHidden = box.checked;
          say();
          toast(box.checked ? "Your real name is hidden." : "Your real name is shown.");
        } catch (e) { box.checked = !box.checked; toast(e.message); }
      });
      return card("Real name", null,
        h("p", { class: "text-2", style: "margin:0 0 10px" }, "Your real name: ", h("b", { text: data.realName }), ". It shows on your profile card next to your username. To change it, ask staff."),
        h("label", { class: "acc-rn-switch", for: "acc-rn-hide" }, box, h("span", { text: "Hide my real name from other players" })),
        status);
    })() : null;
    const activity = data.hasXbox ? (() => {
      const box = h("input", { type: "checkbox", id: "acc-act" });
      box.checked = data.showActivity;
      box.addEventListener("change", async () => {
        try {
          await postJson("/api/account/activity", { show: box.checked });
          toast(box.checked ? "Your Xbox activity shows on your profile." : "Your Xbox activity is hidden.");
        } catch (e) { box.checked = !box.checked; toast(e.message); }
      });
      return card("Activity", "Like Discord: your profile shows what you're playing.",
        h("label", { class: "acc-rn-switch", for: "acc-act" }, box, h("span", { text: "Show my Xbox activity on my profile" })),
        h("p", { class: "text-3 small", style: "margin:8px 0 0", text: "When you're on GalaxySMP it always shows \"Playing Minecraft\". This switch is about what you do on Xbox Live outside the server." }));
    })() : null;
    const wish = (() => {
      const box = h("input", { type: "checkbox", id: "acc-wish" });
      box.checked = data.wishlistHidden;
      box.addEventListener("change", async () => {
        try {
          await postJson("/api/account/wishlist", { hidden: box.checked });
          data.wishlistHidden = box.checked;
          toast(box.checked ? "Your wishlist is hidden." : "Your wishlist shows on your profile.");
        } catch (e) { box.checked = !box.checked; toast(e.message); }
      });
      return card("Wishlist", "Things you hearted in the Store show on your profile, so friends can gift them to you.",
        h("label", { class: "acc-rn-switch", for: "acc-wish" }, box, h("span", { text: "Hide my wishlist from other players" })));
    })();
    const trustCard = (() => {
      const t = data.trust;
      if (!t) return null;
      const mark = (ok) => h("span", { class: ok ? "" : "text-3", text: ok ? "✓" : "○", style: `display:inline-block;width:1.4em;${ok ? "color:#46d39a;font-weight:700" : ""}` });
      const via = { staff: "You're on the team, so you're always a Member.", plan: "Your Galaxy+ / Pro+ plan makes you a Member.", earned: "You earned it by playing, thanks for being a good neighbour." }[t.via];
      return card(`Trust level: ${t.name}`, "New accounts have a few safety limits. They lift on their own as you play, no application needed.",
        h("p", { class: "text-2", style: "margin:0 0 10px" }, h("b", { text: `Level ${t.level} of 2` }), t.level >= 2 ? ` · ${via}` : ""),
        t.level >= 2 ? null : h("div", { style: "display:grid;gap:6px;margin:0 0 10px" },
          h("div", {}, mark(t.hours.ok), `Play ${t.hours.need} hours on the server (`, h("b", { text: `${t.hours.have}` }), ` so far)`),
          h("div", {}, mark(t.age.ok), "Account at least a day old"),
          h("div", {}, mark(t.clean.ok), `No warnings or mutes in the last ${t.clean.days} days`)),
        h("p", { class: "text-3 small", style: "margin:0", text: t.level >= 2
          ? "As a Member you can message anyone and send as many friend requests as you like (unless they have blocked you)."
          : "Until then you can message your friends, staff and anyone who messages you first, and keep up to 5 friend requests waiting." }));
    })();
    return [
      trustCard,
      realName,
      activity,
      wish,
      card("Blocked members", "Blocked members can't send you direct messages.", blocked),
      card("Your data", null,
        h("p", { class: "text-2", style: "margin:0 0 10px", text: "Read what we store and why in the privacy policy. To have your account and messages deleted, open a ticket in Community → Support." }),
        h("p", { class: "text-3 small", style: "margin:0 0 10px", text: "You can also download a copy of your data: your profile, purchases, credits, friends, wishlist and the messages you've sent. It never includes your password or sign-in details." }),
        h("div", { class: "acc-card-foot" }, downloadButton(), h("a", { class: "btn btn-secondary btn-sm", href: "/privacy", text: "Privacy policy" }),
          h("a", { class: "btn btn-ghost btn-sm", href: "/community#support", text: "Contact support" }))),
    ];
  },
};

// ---------- navigation ----------
async function load(name) {
  const sec = SECTIONS[name] ? name : "profile";
  document.querySelectorAll("[data-sec]").forEach((a) => a.setAttribute("aria-current", String(a.dataset.sec === sec)));
  const main = $("acc-main");
  try {
    if (sec !== "notifications") data = await getJson("/api/account");
    const parts = await SECTIONS[sec]();
    main.replaceChildren(...parts.filter(Boolean));
  } catch (e) {
    main.replaceChildren(h("p", { class: "text-3", text: e.message || "Couldn't load your account." }));
  }
}

window.addEventListener("hashchange", () => load(location.hash.slice(1)));
(async () => {
  let me = null;
  try { me = (await getJson("/api/me")).user; } catch { /* signed out */ }
  if (!me) { $("acc-signedout").hidden = false; return; }
  $("acc-app").hidden = false;
  const icons = { profile: "user", looks: "sparkles", notifications: "bell", subscription: "star", purchases: "card", security: "lock2", privacy: "shield" };
  document.querySelectorAll("[data-sec]").forEach((a) => a.prepend(iconEl(icons[a.dataset.sec])));
  load(location.hash.slice(1));
})();

// ---------- Two-step sign-in (Security) ----------
function twoStepCard() {
  const body = h("div", { class: "tf-body" }, h("p", { class: "text-3", style: "margin:0", text: "Loading…" }));
  const box = card("Two-step sign-in", "Optional. When it's on, signing in with your password also asks for a 6-digit code from an authenticator app on your phone, so nobody can get in with just your password.", body);
  const codeInput = (id) => h("input", { class: "input", id, inputmode: "numeric", autocomplete: "one-time-code", maxlength: 12, placeholder: "123456", style: "max-width:200px" });
  const showBackups = (codes, title) => openDialog({
    title,
    body: h("div", {},
      h("p", { class: "text-2", style: "margin:0 0 10px", text: "Save these somewhere safe (a screenshot or your notes). Each one works once if you lose your phone. You won't see them again." }),
      h("div", { class: "tf-backups" }, ...codes.map((c) => h("code", { text: c })))),
    actions: [{ label: "Copy all", onClick: async () => { await navigator.clipboard?.writeText(codes.join("\n")); toast("Backup codes copied."); return false; } },
      { label: "I saved them", kind: "primary" }],
  });
  async function draw() {
    let s;
    try { s = await getJson("/api/account/2fa"); } catch (e) { body.replaceChildren(h("p", { class: "form-error", text: e.message })); return; }
    if (!s.on) {
      const start = h("button", { class: "btn btn-primary", type: "button", text: "Turn on two-step sign-in" });
      start.addEventListener("click", setup);
      body.replaceChildren(h("span", { class: "sg-status declined", text: "Off" }), h("div", { class: "acc-card-foot" }, start));
      return;
    }
    const code = codeInput("tf-manage-code");
    const act = async (action) => {
      try {
        const r = await postJson("/api/account/2fa", { action, code: code.value });
        toast(r.message);
        if (r.backupCodes) showBackups(r.backupCodes, "New backup codes");
        draw();
      } catch (e) { toast(e.message); }
    };
    body.replaceChildren(
      h("span", { class: "sg-status done", text: `On since ${new Date(s.since).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}` }),
      h("p", { class: "text-3 small", style: "margin:8px 0", text: `${s.backupsLeft} backup code${s.backupsLeft === 1 ? "" : "s"} left. To make new ones or turn this off, enter a code from your app first.` }),
      field("Code from your app", code),
      h("div", { class: "cx-row" },
        h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "New backup codes", onclick: () => act("backups") }),
        h("button", { class: "btn btn-danger btn-sm", type: "button", text: "Turn off", onclick: () => act("disable") })));
  }
  async function setup() {
    let r;
    try { r = await postJson("/api/account/2fa", { action: "start" }); } catch (e) { toast(e.message); return; }
    const code = codeInput("tf-setup-code");
    const pretty = r.secret.match(/.{1,4}/g).join(" ");
    openDialog({
      title: "Turn on two-step sign-in",
      body: h("div", { class: "tf-setup" },
        h("p", { class: "text-2", style: "margin:0", text: "1. Install an authenticator app (any one works, for example Google Authenticator, Microsoft Authenticator or your phone's built-in passwords app)." }),
        h("p", { class: "text-2", style: "margin:0", text: "2. On this phone, tap the button. On a computer, add an account in the app and type this setup key:" }),
        h("a", { class: "btn btn-secondary btn-sm", href: r.url, text: "Add to my authenticator app" }),
        h("code", { class: "tf-key", text: pretty }),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Copy setup key", onclick: async () => { await navigator.clipboard?.writeText(r.secret); toast("Setup key copied."); } }),
        h("p", { class: "text-2", style: "margin:0", text: "3. Enter the 6-digit code the app shows:" }),
        code),
      actions: [{ label: "Cancel" }, { label: "Turn on", kind: "primary", onClick: async () => {
        const res = await postJson("/api/account/2fa", { action: "enable", code: code.value });
        toast(res.message);
        draw();
        showBackups(res.backupCodes, "Your backup codes");
      } }],
    });
    setTimeout(() => code.focus(), 50);
  }
  draw();
  return box;
}

// ---------- Download my data (Privacy) ----------
function downloadButton() {
  const btn = h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Download my data" });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "Preparing…";
    try {
      const r = await fetch("/api/account/export", { credentials: "same-origin", cache: "no-store" });
      if (!r.ok) {
        let msg = "Couldn't prepare your data. Try again in a minute.";
        try { msg = (await r.json()).error || msg; } catch { /* not JSON */ }
        throw new Error(msg);
      }
      const url = URL.createObjectURL(await r.blob());
      const a = h("a", { href: url, download: `galaxysmp-my-data-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast("Your data was downloaded.");
    } catch (e) { toast(e.message); }
    btn.disabled = false;
    btn.textContent = "Download my data";
  });
  return btn;
}

// ---------- Signed-in devices (Security) ----------
function devicesCard() {
  const list = h("div", { class: "dv-list" }, h("p", { class: "text-3", style: "margin:0", text: "Loading…" }));
  const others = h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Sign out everywhere else" });
  const box = card("Signed-in devices", "Where your account is signed in right now. If you don't recognize one, sign it out (and change your password).",
    h("div", { class: "stack", style: "gap:10px" }, list, h("div", { class: "row-actions" }, others)));
  const ago = (t) => {
    const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
    return s < 600 ? "Active now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString();
  };
  async function draw() {
    let d;
    try { d = await getJson("/api/account/devices"); } catch (e) { list.replaceChildren(h("p", { class: "form-error", text: e.message })); return; }
    others.disabled = d.devices.length < 2;
    list.replaceChildren(...d.devices.map((x) => h("div", { class: "dv-row" },
      h("span", { class: "dv-ic", "aria-hidden": "true", text: x.kind === "phone" ? "📱" : x.kind === "tablet" ? "📲" : "💻" }),
      h("div", { class: "dv-text" }, h("b", { text: x.name }),
        h("span", { class: "text-3 small", text: `${x.current ? "This device · " : ""}${ago(x.lastUsed)} · signed in ${new Date(x.signedIn).toLocaleDateString()}` })),
      x.current ? h("span", { class: "dv-here", text: "You're here" })
        : h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Sign out", onclick: async () => {
          try { await postJson("/api/account/devices/sign-out", { id: x.id }); toast(`Signed out ${x.name}.`); draw(); } catch (e) { toast(e.message); } } }))));
  }
  others.addEventListener("click", async () => {
    try { const r = await postJson("/api/account/devices/sign-out", { others: true }); toast(`Signed out ${r.count} other device${r.count === 1 ? "" : "s"}.`); draw(); }
    catch (e) { toast(e.message); }
  });
  draw();
  return box;
}
