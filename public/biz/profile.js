// A full company profile in Galaxy Business: cover and brand, key numbers, price chart, products, team, reviews, careers,
// partners and (for BIZ Pro+ companies) analytics for the people who run it.
import { h, getJson, postJson, field, openDialog } from "/js/dialog.js";
import { money } from "/js/money.js";
import { INDUSTRIES } from "/js/stock-math.js";
import { shareCompany } from "/biz/share.js";
import { mountStocks } from "/js/stocks.js";
import { manageDialog } from "/js/company-manage.js";
import { logoInto } from "/biz/kit.js";

const COVERS = {
  slate: "linear-gradient(135deg,#1f2a44,#3a4a74)", indigo: "linear-gradient(135deg,#2a2f7a,#5b63e0)", emerald: "linear-gradient(135deg,#0f4a3c,#22a67e)", rose: "linear-gradient(135deg,#6b1f3d,#d6527f)",
  amber: "linear-gradient(135deg,#6b4310,#e0a030)", sky: "linear-gradient(135deg,#0f3f66,#3aa0e8)", violet: "linear-gradient(135deg,#40206b,#9a5be0)", graphite: "linear-gradient(135deg,#1a1c22,#3b3f4c)",
};
const NS = "http://www.w3.org/2000/svg";
const pct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const tone = (x) => (x > 0.0005 ? "var(--ok)" : x < -0.0005 ? "var(--bad)" : "var(--text-3)");
const px = (c) => (c >= 100000 ? money(Math.round(c)) : `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: c < 100 ? 3 : 2 })}`);
const stars = (n) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));
const indName = (k) => (INDUSTRIES.find(([key]) => key === k) || [0, "Other"])[1];

function chart(values, color) {
  const w = 600, hgt = 150, v = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((y, i) => [(i / (v.length - 1)) * w, hgt - 10 - ((y - lo) / span) * (hgt - 24)]);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("class", "bp-chart"); svg.setAttribute("aria-hidden", "true");
  const area = document.createElementNS(NS, "path"); area.setAttribute("d", `M0,${hgt} L${pts.map((p) => p.join(",")).join(" L")} L${w},${hgt} Z`); area.setAttribute("fill", color); area.setAttribute("opacity", ".14");
  const line = document.createElementNS(NS, "polyline"); line.setAttribute("points", pts.map((p) => p.join(",")).join(" ")); line.setAttribute("fill", "none"); line.setAttribute("stroke", color); line.setAttribute("stroke-width", "2.5"); line.setAttribute("stroke-linejoin", "round"); line.setAttribute("vector-effect", "non-scaling-stroke");
  svg.append(area, line);
  return svg;
}

export function profilePage(page, { id, toast, biz }) {
  let rep = null;
  let tab = "overview", range = "1w", d = null, bz = null, an = null, alive = true, tracked = false;
  const root = h("div", { class: "bp" });
  page.append(root);
  // a hidden helper gives us the trading dialog and the same role information as the rest of the app
  const helperHost = h("div", { hidden: true });
  page.append(helperHost);
  const helper = mountStocks(helperHost, { toast, bare: true, tab: "none", keep: true });

  async function load(r = range) {
    try {
      [d, bz] = await Promise.all([getJson(`/api/stocks/${id}?range=${r}`), getJson(`/api/stocks/${id}/business`)]);
      range = r;
      rep = await getJson(`/api/biz/${id}/rep`).catch(() => null);
      if (bz.canEdit && bz.perks.analytics) an = await getJson(`/api/stocks/${id}/analytics`).catch(() => null);
    } catch (e) { root.replaceChildren(back(), h("p", { class: "sx-empty", text: e.message || "This company isn't available." })); return; }
    if (alive) { draw(); decorate(); }
    if (!tracked) { tracked = true; import("/biz/insights.js").then((m) => m.trackVisit?.(id)).catch(() => {}); }
  }
  // trust, verified, theme and the pinned announcement come from the reputation module (the page works without it)
  async function decorate() {
    if (d.company.status === "active" && !root.querySelector(".bp-investor")) {
      const box = h("section", { class: "bp-card bp-investor" }, h("h2", { text: "For investors" }), h("div", {}));
      root.append(box);
      import("/biz/invest.js").then((m) => m.mountInvestorPanel(box.lastChild, { company: d.company, toast })).catch(() => box.remove());
    }
    if (d.company.status === "active" && !root.querySelector(".bp-store")) {
      const sbox = h("section", { class: "bp-card bp-store" }, h("h2", { text: "Store" }), h("div", {}));
      root.append(sbox);
      import("/biz/commerce.js").then(async (m) => { const el = sbox.lastChild; await m.mountStorefront(el, { company: { id }, toast }); if (!el.children.length) sbox.remove(); }).catch(() => sbox.remove());
    }
    if (d.company.status === "active" && !root.querySelector(".bp-industry")) {
      const ibox = h("div", { class: "bp-industry" });
      root.append(ibox);
      import("/biz/industry.js").then((m) => m.mountCompanyExtras(ibox, { id, toast })).catch(() => ibox.remove());
      const mbox = h("div", {});
      ibox.before(mbox);
      import("/biz/mall.js").then((m) => m.mountMallDirectory(mbox, { id, toast })).catch(() => mbox.remove());
    }
    if (!rep) return;
    try {
      const m = await import("/biz/rep.js");
      const h1 = root.querySelector(".bp-title h1"), cover = root.querySelector(".bp-cover");
      if (rep.verified && h1) h1.append(m.verifiedBadge({ label: true }));
      if (h1 && rep.trust) h1.append(m.trustPill(rep.trust.score));
      if (cover && rep.theme) m.applyTheme(root, rep.theme);
      const banner = m.pinnedBanner(rep.pinned);
      if (banner && cover) cover.after(banner);
    } catch { /* optional */ }
  }
  const back = () => h("button", { type: "button", class: "bp-back", onclick: () => { if (history.length > 1) history.back(); else location.hash = "#/discover"; } }, "← Back");
  const act = async (path, body, okText) => { try { const r = await postJson(path, body); toast(r.message || okText || "Done."); await load(); } catch (e) { toast(e.message || "That didn't work."); } };

  function draw() {
    const c = d.company, b = bz.brand || {}, up = tone(c.change24);
    const cover = COVERS[b.cover] || COVERS.slate;
    const accent = b.accent && /^#[0-9a-f]{6}$/i.test(b.accent) ? b.accent : null;
    const mod = bz.canEdit;
    const tierCls = bz.tier === "BIZ Pro+" ? "pro" : bz.tier === "BIZ+" ? "plus" : "";
    const tabs = [["overview", "Overview"], ["posts", "Posts"], ["products", `Products${bz.products.length ? ` · ${bz.products.length}` : ""}`], ["team", `Team${bz.team.length ? ` · ${bz.team.length}` : ""}`], ["reviews", `Reviews${bz.rating.count ? ` · ${bz.rating.count}` : ""}`], ["careers", `Careers${bz.jobs.length ? ` · ${bz.jobs.length}` : ""}`], ...(mod ? [["analytics", "Analytics"]] : [])];
    const el = h("div", { class: "bp", style: accent ? `--accent:${accent};--accent-text:${accent};--accent-tint:${accent}26` : "" },
      back(),
      h("div", { class: "bp-cover", style: `--cover:${cover}` }),
      h("div", { class: "bp-head" },
        logoInto(h("div", { class: "bp-logo" }), c, bz.profile.emoji || c.name.charAt(0).toUpperCase()),
        h("div", { class: "bp-title" },
          h("h1", {}, c.name, h("span", { class: "bp-pill", text: c.ticker }), bz.visibility === "private" ? h("span", { class: "bp-pill", text: "🔒 Private" }) : null, h("span", { class: `biz-tier ${tierCls}`, text: bz.tier })),
          bz.profile.tagline ? h("p", { class: "bp-tag", text: bz.profile.tagline }) : null),
        h("div", { class: "bp-actions" },
          h("button", { type: "button", class: "btn btn-primary", text: "Trade shares", onclick: async () => { await helper.ready; helper.detail(id); } }),
          h("button", { type: "button", class: "btn btn-secondary", text: "Share", onclick: () => shareCompany(c, { toast, rating: bz.rating?.count ? bz.rating.avg : 0 }) }),
          h("button", { type: "button", class: "btn btn-secondary", text: d.watched ? "✓ Following" : "+ Follow", onclick: () => { postJson("/api/biz/showcase/follow", { kind: "company", target: String(id), on: !d.watched }).catch(() => {}); act(`/api/stocks/${id}/watch`, { on: !d.watched }); } }),
          mod ? h("button", { type: "button", class: "btn btn-secondary", text: "Manage", onclick: () => manageDialog({ id, toast, onChange: load }) }) : null)),
      h("div", { class: "bp-meta" },
        h("span", { text: `${c.kind === "shop" ? "Shop" : "Company"} · ${indName(bz.industry)}` }), h("span", { text: `Founded by ${bz.founder}` }), h("span", { text: `Since ${new Date(bz.createdAt).toLocaleDateString(undefined, { month: "short", year: "numeric" })}` }),
        bz.profile.location ? h("span", { text: `📍 ${bz.profile.location}` }) : null, b.contact ? h("span", { text: `✉️ ${b.contact}` }) : null,
        ...(bz.badges || []).map((x) => h("span", { class: "bp-pill", text: `${x.emoji} ${x.label}` }))),
      h("div", { class: "bp-kpis" },
        kpi("Share price", px(c.price), pct(c.change24), up), kpi("Market value", money(c.marketCap)), kpi("Traded today", money(c.volume24)),
        kpi("Dividend yield", d.stats.yield30 > 0 ? `${(d.stats.yield30 * 100).toFixed(1)}%` : "None"), kpi("Followers", String(bz.followers)), kpi("Rating", bz.rating.count ? `${bz.rating.avg.toFixed(1)} ★` : "No reviews", bz.rating.count ? `${bz.rating.count} reviews` : "")),
      h("div", { class: "bp-tabs", role: "tablist" }, ...tabs.map(([k, l]) => h("button", { type: "button", role: "tab", class: "bp-tab", "aria-selected": String(tab === k), text: l, onclick: () => { tab = k; draw(); } }))),
      tab === "overview" ? overview(c, up) : tab === "posts" ? posts(mod) : tab === "products" ? products() : tab === "team" ? team() : tab === "reviews" ? reviews() : tab === "careers" ? careers() : analytics());
    root.replaceChildren(...el.childNodes);
    root.setAttribute("style", el.getAttribute("style") || "");
  }
  const kpi = (l, v, sub, color) => h("div", { class: "bp-kpi" }, h("span", { text: l }), h("b", { text: v }), sub ? h("span", { style: color ? `color:${color}` : "", text: sub }) : null);

  function overview(c, up) {
    const vals = d.chart.length ? d.chart.map((p) => p.p) : [c.price];
    return h("div", { class: "bp-grid" },
      h("div", { style: "display:grid;gap:18px;min-width:0" },
        h("div", { class: "bp-card" }, h("h2", {}, "Share price", h("span", { class: "sx-ranges", style: "display:flex;gap:4px" }, ...[["1d", "1D"], ["1w", "1W"], ["1m", "1M"], ["all", "All"]].map(([r, l]) => h("button", { type: "button", class: "sx-chip sx-mini", "aria-pressed": String(range === r), text: l, onclick: () => load(r) })))),
          chart(vals, up === "var(--bad)" ? "#f87171" : "#34d399"),
          h("div", { class: "mk-facts" }, fact("All-time high", px(d.stats.high)), fact("All-time low", px(d.stats.low)), fact("Shares for sale", `${c.pool} of ${c.total}`), fact("Company cash", money(c.reserve)))),
        h("div", { class: "bp-card" }, h("h2", { text: "About" }), h("p", { class: "text-2", style: "margin:0", text: bz.description || "This company hasn't written a description yet." })),
        bz.news.length ? h("div", { class: "bp-card" }, h("h2", { text: "News" }), h("div", { class: "bp-list" }, ...bz.news.map((n) => h("div", {}, h("span", { text: n.body }), h("small", { class: "text-3", text: new Date(n.at).toLocaleDateString() }))))) : null),
      h("div", { style: "display:grid;gap:18px;min-width:0" },
        d.holders.length ? h("div", { class: "bp-card" }, h("h2", { text: "Biggest owners" }), h("div", { class: "bp-list" }, ...d.holders.map((x) => h("div", {}, h("span", { text: `${x.name}${x.founder ? " · Founder" : ""}` }), h("b", { text: `${(x.pct * 100).toFixed(1)}%` }))))) : null,
        bz.partners.length ? h("div", { class: "bp-card" }, h("h2", { text: "Partners" }), h("div", { class: "bp-list" }, ...bz.partners.map((x) => h("div", {}, h("a", { href: `#/c/${x.id}`, text: `${x.emoji ? `${x.emoji} ` : ""}${x.name}` }), h("span", { class: "bp-pill", text: x.ticker }))))) : null,
        d.recent.length ? h("div", { class: "bp-card" }, h("h2", { text: "Recent trades" }), h("div", { class: "bp-list" }, ...d.recent.slice(0, 6).map((x) => h("div", {}, h("span", { text: `${x.name} ${x.side === "buy" ? "bought" : x.side === "sell" ? "sold" : x.side}${x.shares ? ` ${x.shares}` : ""}` }), h("b", { text: money(x.cents) }))))) : null));
  }
  const fact = (l, v) => h("div", {}, h("span", { text: l }), h("b", { text: String(v) }));

  function products() {
    return h("div", { class: "bp-card" }, h("h2", {}, "Products and services", mod() ? h("button", { type: "button", class: "sx-chip sx-mini", text: "Edit", onclick: () => manageDialog({ id, toast, onChange: load }) }) : null),
      bz.products.length ? h("div", { class: "bp-list" }, ...bz.products.map((x) => h("div", {}, h("span", {}, h("b", { text: x.name }), x.note ? h("small", { class: "text-3", text: `  ${x.note}` }) : null), h("b", { text: money(x.price) })))) : h("p", { class: "sx-empty", text: "Nothing listed yet." }));
  }
  const mod = () => bz.canEdit;

  // the company's posts (people follow the company to see them in their feed)
  function posts(canPost) {
    const box = h("div", {});
    import("/biz/linked.js").then((m) => m.mountCompanyPosts(box, { companyId: id, canPost, toast })).catch(() => box.append(h("p", { class: "text-3", text: "Posts couldn't load." })));
    return box;
  }

  function team() {
    return h("div", { class: "bp-card" }, h("h2", { text: "Team" }),
      h("div", { class: "bp-list" }, h("div", {}, h("span", { class: "bp-person" }, h("span", { class: "bp-face", text: bz.founder.charAt(0).toUpperCase() }), h("span", {}, h("b", { text: bz.founder }), h("br"), h("small", { class: "text-3", text: "Founder" })))),
        ...bz.team.map((m) => h("div", {}, h("span", { class: "bp-person" }, h("span", { class: "bp-face", text: m.name.charAt(0).toUpperCase() }), h("span", {}, h("b", { text: m.name }), h("br"), h("small", { class: "text-3", text: m.title })))))));
  }

  function reviews() {
    const write = () => {
      const st = h("select", { class: "input" }, ...[5, 4, 3, 2, 1].map((n) => h("option", { value: n, text: stars(n) })));
      const msg = h("input", { class: "input", maxlength: 140, placeholder: "How was it? (optional)" });
      openDialog({ title: "Review this company", body: h("div", { class: "form" }, field("Rating", st), field("Comment", msg)),
        actions: [{ label: "Cancel" }, { label: "Post", kind: "primary", onClick: async () => { const r = await postJson(`/api/stocks/${id}/reviews`, { stars: Number(st.value), body: msg.value }); toast(r.message); await load(); } }] });
    };
    const reply = (r) => {
      const msg = h("input", { class: "input", maxlength: 140, value: r.reply || "" });
      openDialog({ title: `Reply to ${r.name}`, body: h("div", { class: "form" }, field("Your reply (empty removes it)", msg)),
        actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: async () => { const x = await postJson(`/api/stocks/${id}/reviews/reply`, { name: r.name, body: msg.value }); toast(x.message); await load(); } }] });
    };
    return h("div", { class: "bp-card" }, h("h2", {}, bz.rating.count ? `${bz.rating.avg.toFixed(1)} ★ from ${bz.rating.count} ${bz.rating.count === 1 ? "review" : "reviews"}` : "Reviews", bz.canReview ? h("button", { type: "button", class: "btn btn-secondary", text: "Write a review", onclick: write }) : null),
      bz.reviews.length ? h("div", { class: "bp-list" }, ...bz.reviews.map((r) => h("div", {}, h("span", { style: "flex:1 1 100%" }, h("span", { class: "bp-stars", text: stars(r.stars) }), `  ${r.name}`, h("small", { class: "text-3", text: `  ${new Date(r.at).toLocaleDateString()}` })),
        r.body ? h("span", { class: "text-2", style: "flex:1 1 100%", text: r.body }) : null,
        r.reply ? h("span", { class: "text-3", style: "flex:1 1 100%", text: `↳ ${bz.founder}'s company replied: ${r.reply}` }) : null,
        mod() ? h("button", { type: "button", class: "sx-link", text: r.reply ? "Edit reply" : "Reply", onclick: () => reply(r) }) : null))) : h("p", { class: "sx-empty", text: "No reviews yet." }));
  }

  function careers() {
    const apply = (j) => import("/biz/industry.js").then((m) => m.applyDialog(j, id, async (r) => { toast(r.message); await load(); }));
    return h("div", { class: "bp-card" }, h("h2", { text: "Open positions" }),
      bz.jobs.length ? h("div", { class: "bp-list" }, ...bz.jobs.map((j) => h("div", {}, h("span", {}, h("b", { text: j.title }), h("br"), h("small", { class: "text-3", text: `${money(j.wage)} per payday${j.description ? ` · ${j.description}` : ""}${j.questions?.length ? ` · ${j.questions.length}-question form` : ""}` })),
        j.applied ? h("span", { class: "bp-pill", text: j.applied === "accepted" ? "Hired" : j.applied === "declined" ? "Declined" : "Applied" }) : bz.canApply ? h("button", { type: "button", class: "btn btn-secondary", text: "Apply", onclick: () => apply(j) }) : null))) : h("p", { class: "sx-empty", text: "No open positions right now." }));
  }

  function analytics() {
    if (!bz.perks.analytics) {
      return h("div", { class: "bp-upsell" }, h("b", { text: "Analytics are a BIZ Pro+ feature" }), h("p", { class: "text-2", style: "margin:0", text: "See profile views, trading volume, followers and holders over the last 14 days, and get a custom accent colour and featured placement. BIZ Pro+ comes with Galaxy Pro+." }),
        h("a", { class: "btn btn-primary", href: "#/plans", text: "Compare plans" }));
    }
    if (!an) return h("p", { class: "sx-empty", text: "Analytics aren't available right now." });
    const bars = (rows, get, fmt) => { const max = Math.max(1, ...rows.map(get)); return h("div", {}, h("div", { class: "bp-bars" }, ...rows.map((r) => h("i", { style: `height:${Math.max(3, (get(r) / max) * 100)}%`, title: `${r.day}: ${fmt(get(r))}` }))), h("small", { class: "text-3", text: `${rows[0].day.slice(5)} – ${rows[rows.length - 1].day.slice(5)}` })); };
    const totalViews = an.views.reduce((a, r) => a + r.n, 0);
    return h("div", { class: "bp-grid" },
      h("div", { class: "bp-card" }, h("h2", {}, "Profile views", h("small", { text: `${totalViews} in 14 days` })), bars(an.views, (r) => r.n, (v) => `${v} views`)),
      h("div", { class: "bp-card" }, h("h2", {}, "Trading volume", h("small", { text: money(an.volume.reduce((a, r) => a + r.cents, 0)) })), bars(an.volume, (r) => r.cents, (v) => money(v))),
      h("div", { class: "bp-card" }, h("h2", { text: "Audience" }), h("div", { class: "mk-facts" }, fact("Followers", an.followers), fact("Shareholders", an.holders))));
  }

  load();
  const timer = setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector("dialog[open]")) load(); }, 30000);
  return () => { alive = false; clearInterval(timer); helper?.(); };
}
