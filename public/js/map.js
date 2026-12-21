// Live server map: regions of 256 x 256 blocks drawn by the server, plus plots, shops, spawn and
// the heads of online players. Drag (or arrow keys) to move, wheel/pinch (or + and -) to zoom.
import "/js/site.js";
import { faceSvg } from "/js/face.js";

const $ = (id) => document.getElementById(id);
const canvas = $("map-view");
const g = canvas.getContext("2d");
const view = { x: 0, z: 0, scale: 2 };  // centre (blocks) and pixels per block
const MIN = 0.25, MAX = 12;
let info = { regions: [], players: [], markers: [], plots: [], places: [], towns: [], streets: [], regionSize: 256 };
const regions = new Map();      // "rx,rz" -> { v, img (canvas) | null, loading }
const heads = new Map();        // xuid -> Image
let follow = null;
let firstLoad = true;
let dirty = true;

const COLORS = { plot: "rgba(109, 220, 140, .9)", shop: "rgba(255, 196, 60, .95)", area: "rgba(111, 170, 255, .9)", public: "rgba(190, 140, 255, .95)", mine: "rgba(220, 225, 240, .8)" };
// Which plots to draw: free plots (green), public player plots (purple, tap for details), your own, shops and areas.
// Other players' private plots aren't shown at all.
const drawable = (p) => p.kind !== "plot" || p.available || p.public || p.mine;
const plotColor = (p) => (p.kind !== "plot" ? COLORS[p.kind] || COLORS.plot : p.public ? COLORS.public : p.mine ? COLORS.mine : COLORS.plot);
const plotAt = (wx, wz) => info.plots.filter(drawable).find((q) => wx >= Math.min(q.x1, q.x2) && wx <= Math.max(q.x1, q.x2) + 1 && wz >= Math.min(q.z1, q.z2) && wz <= Math.max(q.z1, q.z2) + 1);

function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  dirty = true;
}
const toScreen = (x, z) => {
  const dpr = window.devicePixelRatio || 1;
  return [canvas.width / 2 + (x - view.x) * view.scale * dpr, canvas.height / 2 + (z - view.z) * view.scale * dpr];
};
const toWorld = (sx, sy) => {
  const dpr = window.devicePixelRatio || 1;
  return [view.x + (sx * dpr - canvas.width / 2) / (view.scale * dpr), view.z + (sy * dpr - canvas.height / 2) / (view.scale * dpr)];
};

async function loadRegion(r) {
  const key = `${r.rx},${r.rz}`;
  const have = regions.get(key);
  if (have && (have.v === r.v || have.loading)) return;
  regions.set(key, { v: r.v, img: have?.img || null, loading: true });
  try {
    const buf = await fetch(`/api/map/region/${r.rx}/${r.rz}?v=${r.v}`).then((x) => x.arrayBuffer());
    const size = info.regionSize;
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(buf), size, size), 0, 0);
    regions.set(key, { v: r.v, img: c, loading: false });
    dirty = true;
  } catch {
    regions.set(key, { v: 0, img: have?.img || null, loading: false });
  }
}

function visibleRegions() {
  const size = info.regionSize;
  const [x0, z0] = toWorld(0, 0);
  const r = canvas.getBoundingClientRect();
  const [x1, z1] = toWorld(r.width, r.height);
  return info.regions.filter((rg) => rg.rx * size < x1 && (rg.rx + 1) * size > x0 && rg.rz * size < z1 && (rg.rz + 1) * size > z0);
}

function head(p) {
  let img = heads.get(p.xuid);
  if (!img) {
    img = new Image();
    img.onload = () => { dirty = true; };
    img.onerror = () => { img.onerror = null; img.src = faceSvg(p.name); };
    img.src = p.xuid ? `/api/head/${p.xuid}` : faceSvg(p.name);
    heads.set(p.xuid, img);
  }
  return img;
}

// Map paper (like an in-game map item): shown where nobody has explored yet.
let paper = null;
function paperPattern() {
  if (paper) return paper;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d");
  x.fillStyle = "#dcc79a";
  x.fillRect(0, 0, 64, 64);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 64 * 64 / 3; i++) {  // speckles, like the paper texture
    const v = rnd();
    x.fillStyle = v < 0.5 ? "rgba(150, 118, 70, .10)" : "rgba(255, 245, 220, .14)";
    x.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1, 1);
  }
  paper = g.createPattern(c, "repeat");
  return paper;
}

function draw() {
  dirty = false;
  const dpr = window.devicePixelRatio || 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = paperPattern();
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingEnabled = view.scale < 1;
  const size = info.regionSize;
  for (const rg of visibleRegions()) {
    loadRegion(rg);
    const have = regions.get(`${rg.rx},${rg.rz}`);
    if (!have?.img) continue;
    const [sx, sy] = toScreen(rg.rx * size, rg.rz * size);
    g.drawImage(have.img, Math.floor(sx), Math.floor(sy), Math.ceil(size * view.scale * dpr) + 1, Math.ceil(size * view.scale * dpr) + 1);
  }
  // plots and shops
  g.lineWidth = Math.max(1, dpr * (view.scale >= 2 ? 2 : 1));
  for (const p of info.plots) {
    if (!drawable(p)) continue;
    const [ax, az] = toScreen(Math.min(p.x1, p.x2), Math.min(p.z1, p.z2));
    const [bx, bz] = toScreen(Math.max(p.x1, p.x2) + 1, Math.max(p.z1, p.z2) + 1);
    if (bx < 0 || bz < 0 || ax > canvas.width || az > canvas.height) continue;
    const col = plotColor(p);
    g.strokeStyle = col;
    g.fillStyle = col.replace(/[\d.]+\)$/, p.public ? ".2)" : ".12)");
    g.setLineDash(p.kind === "plot" && p.mine && !p.public ? [6 * dpr, 4 * dpr] : []);
    g.fillRect(ax, az, bx - ax, bz - az);
    g.strokeRect(ax, az, bx - ax, bz - az);
    g.setLineDash([]);
    const text = p.kind === "plot" ? (p.public ? p.label || `${p.owner}'s plot` : p.mine ? "Your plot (private)" : "") : p.label;
    if (text && view.scale >= 1.5 && bx - ax > 60 * dpr) label(text, (ax + bx) / 2, az + 14 * dpr, 11);
  }
  drawStreets();
  // towns: a soft circle in the town's colour around its shared plots, with the name
  for (const t of info.towns || []) {
    if (!shown("town")) break;
    const [x, y] = toScreen(t.x, t.z);
    const r = Math.max(18 * dpr, 48 * view.scale * dpr);
    if (x < -r || y < -r || x > canvas.width + r || y > canvas.height + r) continue;
    g.fillStyle = hexA(t.color, 0.16); g.strokeStyle = hexA(t.color, 0.9); g.lineWidth = 2 * dpr;
    g.setLineDash([8 * dpr, 6 * dpr]);
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.setLineDash([]);
    pin(x, y, "town", t.color);
    label(t.name, x, y - 16 * dpr, 13);
  }
  // landmarks, businesses and player places
  for (const p of info.places || []) {
    if (!shown(p.kind)) continue;
    const [x, y] = toScreen(p.x, p.z);
    if (x < -40 || y < -40 || x > canvas.width + 40 || y > canvas.height + 40) continue;
    pin(x, y, p.kind);
    if (view.scale >= 0.7 || p.kind === "landmark") label(p.name, x, y - 16 * dpr, p.kind === "landmark" ? 12 : 11);
  }
  // spawn, warps and other markers
  for (const m of info.markers) {
    const [x, y] = toScreen(m.x, m.z);
    g.fillStyle = "#fff";
    g.beginPath(); g.arc(x, y, 7 * dpr, 0, Math.PI * 2); g.fill();
    g.fillStyle = m.kind === "warp" ? "#22c3e6" : "#8a5cff";
    g.beginPath(); g.arc(x, y, 4.5 * dpr, 0, Math.PI * 2); g.fill();
    label(m.label, x, y - 14 * dpr, 12);
  }
  // players (heads), drawn last so they sit on top
  for (const p of info.players) {
    const [x, y] = toScreen(p.x, p.z);
    const s = 22 * dpr;
    g.fillStyle = "rgba(0,0,0,.55)";
    g.fillRect(x - s / 2 - 2 * dpr, y - s / 2 - 2 * dpr, s + 4 * dpr, s + 4 * dpr);
    const img = head(p);
    if (img.complete && img.naturalWidth) { g.imageSmoothingEnabled = false; g.drawImage(img, x - s / 2, y - s / 2, s, s); }
    label(p.name, x, y + s / 2 + 14 * dpr, 12);
  }
  $("map-empty").hidden = info.regions.length > 0;
}

// Streets: a soft line through a street's signs, with its name on a small green street sign.
function drawStreets() {
  const dpr = window.devicePixelRatio || 1;
  for (const s of info.streets || []) {
    const pts = s.pts.map(([x, z]) => toScreen(x + 0.5, z + 0.5));
    if (pts.length > 1) {
      g.lineJoin = g.lineCap = "round";
      for (const [w, c] of [[5, "rgba(255, 255, 255, .75)"], [3, "rgba(0, 106, 77, .95)"]]) {
        g.strokeStyle = c; g.lineWidth = w * dpr;
        g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      }
      g.lineCap = "butt";
    }
    if (view.scale < 0.7) continue;
    // the name sits in the middle of the street's longest part
    let at = pts[0], best = -1;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (d > best) { best = d; at = [(pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2]; }
    }
    const [x, y] = at;
    if (x < -200 || y < -40 || x > canvas.width + 200 || y > canvas.height + 40) continue;
    g.font = `700 ${11 * dpr}px Inter, system-ui, sans-serif`;
    const w = g.measureText(s.name).width + 12 * dpr, h = 18 * dpr;
    g.fillStyle = "#006a4d"; g.strokeStyle = "#fff"; g.lineWidth = 1.5 * dpr;
    g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 3 * dpr); g.fill(); g.stroke();
    g.fillStyle = "#fff"; g.textAlign = "center";
    g.fillText(s.name, x, y + 4 * dpr);
  }
  if (found) {
    const [x, y] = toScreen(found.x, found.z);
    pin(x, y, "address", "#e5484d");
    label(found.address, x, y - 16 * dpr, 13);
  }
}

// Map pins: one shape per kind, so they read at a glance.
const PIN = { town: "#2457eb", landmark: "#f5b524", business: "#22c3e6", place: "#ec5fa8" };
function pin(x, y, kind, color) {
  const dpr = window.devicePixelRatio || 1;
  const r = 8 * dpr;
  g.fillStyle = "rgba(5, 7, 18, .85)";
  g.beginPath(); g.arc(x, y, r + 2 * dpr, 0, Math.PI * 2); g.fill();
  g.fillStyle = color || PIN[kind] || "#fff";
  g.beginPath();
  if (kind === "landmark") {          // star
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
  } else if (kind === "business") {   // rounded square
    g.roundRect(x - r * 0.75, y - r * 0.75, r * 1.5, r * 1.5, 2 * dpr);
  } else if (kind === "town") {       // house
    g.moveTo(x, y - r * 0.85); g.lineTo(x + r * 0.8, y - r * 0.1); g.lineTo(x + r * 0.55, y - r * 0.1); g.lineTo(x + r * 0.55, y + r * 0.7);
    g.lineTo(x - r * 0.55, y + r * 0.7); g.lineTo(x - r * 0.55, y - r * 0.1); g.lineTo(x - r * 0.8, y - r * 0.1);
  } else {                            // dot
    g.arc(x, y, r * 0.62, 0, Math.PI * 2);
  }
  g.closePath(); g.fill();
}
function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  const n = m ? parseInt(m[1], 16) : 0x2457eb;
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// Which kinds of places show (the chips above the Places list); plots, shops, spawn and warps always show.
let filter = "all";
const shown = (kind) => filter === "all" || filter === kind;
const placeNear = (wx, wz) => {
  const near = (q) => Math.abs(q.x - wx) * view.scale < 12 && Math.abs(q.z - wz) * view.scale < 12;
  const place = (info.places || []).find((p) => shown(p.kind) && near(p));
  if (place) return place;
  const town = shown("town") && (info.towns || []).find(near);
  return town ? { town } : null;
};

function label(text, x, y, px) {
  const dpr = window.devicePixelRatio || 1;
  g.font = `600 ${px * dpr}px Inter, system-ui, sans-serif`;
  g.textAlign = "center";
  g.lineWidth = 3 * dpr;
  g.lineJoin = "round";
  g.strokeStyle = "rgba(5, 7, 18, .85)";
  g.strokeText(text, x, y);
  g.fillStyle = "#fff";
  g.fillText(text, x, y);
}

function loop() {
  if (follow) {
    const p = info.players.find((q) => q.name === follow);
    if (!p) setFollow(null);   // they went offline (or to another dimension)
    else if (in3d) {
      const t = m3d.target;
      if (Math.abs(p.x - t.x) > 0.5 || Math.abs(p.z - t.z) > 0.5) m3d.goTo(t.x + (p.x - t.x) * 0.15, t.z + (p.z - t.z) * 0.15);
    } else if (Math.abs(p.x - view.x) > 0.5 || Math.abs(p.z - view.z) > 0.5) { view.x += (p.x - view.x) * 0.2; view.z += (p.z - view.z) * 0.2; dirty = true; }
  }
  if (dirty) draw();
  requestAnimationFrame(loop);
}

function goTo(x, z, scale) {
  view.x = x; view.z = z;
  if (scale) view.scale = scale;
  dirty = true;
  if (in3d) m3d.goTo(x, z);
}

// ---------- 3D view (map3d.js, loaded the first time it's opened) ----------
let m3d = null, in3d = false;
async function toggle3d() {
  const btn = $("map-3d");
  if (!in3d) {
    if (!m3d) {
      btn.disabled = true;
      const mod = await import("/js/map3d.js");
      m3d = mod.createMap3D({
        stage: canvas.parentElement, info: () => info, head,
        onPlotTap: (plot) => { if (plot.kind === "plot" && (plot.public || plot.mine)) import("/js/map-plot.js").then((m) => m.openPlot(plot.id, () => refresh())); },
      });
      btn.disabled = false;
      if (!m3d) { btn.hidden = true; return; }  // no WebGL on this device
    }
    in3d = true;
    canvas.hidden = true;
    $("map-tip").hidden = true;
    $("map-coords").textContent = "";
    document.body.classList.add("map-in-3d");
    m3d.show(view.x, view.z);
  } else {
    in3d = false;
    const t = m3d.hide();
    canvas.hidden = false;
    document.body.classList.remove("map-in-3d");
    goTo(t.x, t.z);
  }
  btn.textContent = in3d ? "2D" : "3D";
  btn.setAttribute("aria-pressed", String(in3d));
  btn.setAttribute("aria-label", in3d ? "Back to the flat map" : "Show the map in 3D");
}

function zoom(f, sx, sy) {
  if (in3d) { m3d.zoom(f); return; }
  const r = canvas.getBoundingClientRect();
  sx ??= r.width / 2; sy ??= r.height / 2;
  const [wx, wz] = toWorld(sx, sy);
  view.scale = Math.min(MAX, Math.max(MIN, view.scale * f));
  const [nx, nz] = toWorld(sx, sy);
  view.x += wx - nx; view.z += wz - nz;
  dirty = true;
}

// ---------- find an address ----------
let found = null;   // { address, x, z }: the red pin
async function findAddress(q) {
  const note = $("map-find-note");
  note.textContent = "";
  if (!q.trim()) { found = null; dirty = true; return; }
  try {
    const res = await fetch(`/api/map/address?q=${encodeURIComponent(q)}`);
    const d = await res.json();
    if (!d.ok) { note.textContent = d.error || "The map doesn't know that address."; return; }
    found = d;
    note.textContent = d.label ? `${d.address} · ${d.label}` : d.address;
    setFollow(null);
    goTo(d.x, d.z, Math.max(view.scale, 3));
    closeSide();
  } catch { note.textContent = "That didn't work. Please try again."; }
}
$("map-find").addEventListener("submit", (e) => { e.preventDefault(); findAddress($("map-find-q").value); });
// galaxymc.us/map#address=123 Galaxy Ave (links in chat)
function fromHash() {
  const q = new URLSearchParams(location.hash.slice(1)).get("address");
  if (!q) return;
  $("map-find-q").value = q;
  findAddress(q);
}
window.addEventListener("hashchange", fromHash);

// ---------- side lists ----------
function sideButton(text, sub, onClick, img) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "map-item";
  if (img) b.append(img);
  const t = document.createElement("span");
  const n = document.createElement("b"); n.textContent = text;
  t.append(n);
  if (sub) { const s = document.createElement("small"); s.textContent = sub; t.append(s); }
  b.append(t);
  b.addEventListener("click", onClick);
  return b;
}

function renderSide() {
  $("map-online-n").textContent = info.players.length ? String(info.players.length) : "";
  const pl = $("map-players");
  pl.replaceChildren(...(info.players.length ? info.players.map((p) => {
    const img = document.createElement("img");
    img.className = "map-face"; img.alt = ""; img.width = 24; img.height = 24;
    img.src = p.xuid ? `/api/head/${p.xuid}` : faceSvg(p.name);
    img.onerror = () => { img.onerror = null; img.src = faceSvg(p.name); };
    const b = sideButton(p.name, follow === p.name ? "Following · tap to stop" : `${Math.round(p.x)}, ${Math.round(p.z)} · tap to follow`, () => {
      setFollow(follow === p.name ? null : p.name);
      closeSide();
    }, img);
    if (follow === p.name) b.classList.add("on");
    return b;
  }) : [Object.assign(document.createElement("p"), { className: "text-3 small", textContent: "Nobody is online in the Overworld." })]));
  const chips = $("map-chips");
  const counts = { town: (info.towns || []).length, landmark: 0, business: 0, place: 0 };
  for (const p of info.places || []) counts[p.kind] = (counts[p.kind] || 0) + 1;
  chips.replaceChildren(...[["all", "All"], ["town", "Towns"], ["business", "Businesses"], ["landmark", "Landmarks"], ["place", "Player places"]]
    .filter(([k]) => k === "all" || counts[k]).map(([k, name]) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = `map-chip${filter === k ? " on" : ""}`; b.textContent = k === "all" ? name : `${name} ${counts[k]}`;
      b.setAttribute("aria-pressed", String(filter === k));
      b.addEventListener("click", () => { filter = filter === k ? "all" : k; dirty = true; renderSide(); });
      return b;
    }));
  const SUB = { landmark: "Landmark", business: "Business", place: "Player place" };
  const extra = [
    ...(info.towns || []).filter(() => shown("town")).map((t) => ({ name: t.name, sub: `Town · ${t.members} member${t.members === 1 ? "" : "s"}`, x: t.x, z: t.z, open: () => openPlace({ town: t }) })),
    ...(info.places || []).filter((p) => shown(p.kind)).map((p) => ({ name: p.name, sub: p.kind === "business" && p.company ? `Business · ${p.company.name}` : p.kind === "place" ? `${SUB.place} · ${p.by}` : SUB[p.kind], x: p.x, z: p.z, open: () => openPlace(p) })),
  ];
  const places = filter !== "all" ? extra : [
    ...extra,
    ...info.markers.map((m) => ({ name: m.label, sub: m.kind === "warp" ? `Warp · ${m.owner || ""} · tap to visit` : "Spawn", x: m.x, z: m.z, marker: m })),
    ...info.plots.filter((p) => drawable(p) && (p.kind !== "plot" || p.public) && (p.label || p.public)).map((p) => ({ ...p, label: p.label || `${p.owner}'s plot` })).map((p) => ({ name: p.label, sub: p.kind === "shop" ? `Shop${p.owner ? ` · ${p.owner}` : ""}` : p.kind === "area" ? "Area" : `Plot · ${p.owner}`, x: (p.x1 + p.x2) / 2, z: (p.z1 + p.z2) / 2 })),
  ];
  $("map-places").replaceChildren(...(places.length ? places.slice(0, 60).map((p) => sideButton(p.name, p.sub, () => {
    setFollow(null); goTo(p.x, p.z, Math.max(view.scale, 2.5)); closeSide();
    if (p.marker?.kind === "warp") warpCard(p.marker);
    p.open?.();
  })) :
    [Object.assign(document.createElement("p"), { className: "text-3 small", textContent: filter === "all" ? "No places yet." : "Nothing here yet." })]));
  const at = info.playersAt ? new Date(info.playersAt) : null;
  $("map-sub").textContent = info.regions.length ? `${info.regions.reduce((n, r) => n + r.chunks, 0).toLocaleString()} chunks mapped${at ? ` · live` : ""}. The world fills in as players explore.` : "The world fills in as players explore.";
}

async function refresh() {
  try {
    const res = await fetch("/api/map/info");
    const d = await res.json();
    if (res.status === 401) { comingSoon(true); return; }
    if (!d.ok) return;
    if (!d.enabled) { comingSoon(); return; }
    info = d;
    if (firstLoad) {
      firstLoad = false;
      const spawn = d.markers.find((m) => m.kind === "spawn");
      const p = d.players[0];
      if (spawn) goTo(spawn.x, spawn.z, 2);
      else if (p) goTo(p.x, p.z, 2);
      else if (d.regions.length) {
        const r = d.regions.reduce((a, b) => (b.chunks > a.chunks ? b : a));
        goTo((r.rx + 0.5) * d.regionSize, (r.rz + 0.5) * d.regionSize, 1);
      }
      fromHash();
    }
    renderSide();
    dirty = true;
    if (in3d) m3d.update();
  } catch { /* try again next time */ }
}

// The map is switched off (Control Panel): show the Coming soon page instead.
let soon = false;
function comingSoon(signIn = false) {
  if (soon) return;
  soon = true;
  if (signIn) {  // the map is on, but it's for signed-in members
    const card = document.querySelector("#map-soon .map-soon-card");
    card.querySelector(".pill-soon").textContent = "Members only";
    card.querySelector("p").textContent = "Sign in to see the live map of the GalaxySMP world: the land from above, plots, shops and where your friends are playing.";
    card.querySelector(".map-soon-actions").innerHTML = '<a class="btn btn-primary" href="/community">Sign in</a><a class="btn btn-secondary" href="/join">How to join</a>';
  }
  document.body.classList.remove("map-page");
  document.querySelector(".map-shell").hidden = true;
  $("map-soon").hidden = false;
  clearInterval(refreshTimer);
}

// ---------- input ----------
const pointers = new Map();
let pinch = null;
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale };
  }
});
canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect();
  const [wx, wz] = toWorld(e.clientX - r.left, e.clientY - r.top);
  $("map-coords").textContent = `X ${Math.floor(wx)}  Z ${Math.floor(wz)}`;
  hover(e.clientX - r.left, e.clientY - r.top, wx, wz);
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  if (pointers.size === 2 && pinch) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [a, b] = [...pointers.values()];
    const f = (pinch.scale * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d) / view.scale;
    zoom(f, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
    return;
  }
  const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (dx || dy) { if (follow) setFollow(null); view.x -= dx / view.scale; view.z -= dy / view.scale; dirty = true; }
});
let downAt = null;
canvas.addEventListener("pointerdown", (e) => { downAt = { x: e.clientX, y: e.clientY }; });
const up = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (e.type === "pointerup" && downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 6) {
    const r = canvas.getBoundingClientRect();
    const [wx, wz] = toWorld(e.clientX - r.left, e.clientY - r.top);
    const near = (q) => Math.abs(q.x - wx) * view.scale < 14 && Math.abs(q.z - wz) * view.scale < 14;
    if (picking) { finishPick(wx, wz); downAt = null; return; }
    const player = info.players.find(near);
    const spot = !player && placeNear(wx, wz);
    if (spot) { openPlace(spot); downAt = null; return; }
    const warp = !player && info.markers.find((m) => m.kind === "warp" && near(m));
    const plot = !player && !warp && plotAt(wx, wz);
    if (player) setFollow(follow === player.name ? null : player.name);
    else if (warp) warpCard(warp);
    else if (plot && plot.kind === "plot" && (plot.public || plot.mine)) import("/js/map-plot.js").then((m) => m.openPlot(plot.id, () => refresh()));
    else if (plot && (plot.kind === "shop" || plot.kind === "area")) import("/js/map-plot.js").then((m) => m.placeCard(plot));
  }
  downAt = null;
};
canvas.addEventListener("pointerup", up);
canvas.addEventListener("pointercancel", up);
canvas.addEventListener("pointerleave", () => { $("map-tip").hidden = true; });
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
canvas.addEventListener("keydown", (e) => {
  const step = 60 / view.scale;
  const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (keys[e.key]) { if (follow) setFollow(null); view.x += keys[e.key][0]; view.z += keys[e.key][1]; dirty = true; e.preventDefault(); }
  else if (e.key === "+" || e.key === "=") { zoom(1.4); e.preventDefault(); }
  else if (e.key === "-" || e.key === "_") { zoom(1 / 1.4); e.preventDefault(); }
});

// Following a player: the map keeps them in the middle (2D and 3D) until you stop or drag the map.
function setFollow(name) {
  follow = name;
  let chip = document.getElementById("map-follow");
  if (!chip) {
    chip = document.createElement("div");
    chip.id = "map-follow";
    chip.className = "map-follow";
    canvas.parentElement.append(chip);
  }
  chip.hidden = !name;
  if (name) {
    const p = info.players.find((q) => q.name === name);
    if (p && !in3d) goTo(p.x, p.z, Math.max(view.scale, 3));
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "Stop";
    b.addEventListener("click", () => setFollow(null));
    const t = document.createElement("span"); t.textContent = `Following ${name}`;
    chip.replaceChildren(t, b);
  }
  renderSide();
}

// Towns, businesses, landmarks and player places (map-places.js)
function openPlace(p) {
  import("/js/map-places.js").then((m) => (p.town ? m.townCard(p.town) : m.placeCard(p, () => refresh())));
}
// "Add a place": tap the spot on the map, then name it.
let picking = false;
function startPick() {
  if (in3d) toggle3d();
  picking = true;
  document.body.classList.add("map-picking");
  $("map-pick").hidden = false;
}
function stopPick() {
  picking = false;
  document.body.classList.remove("map-picking");
  $("map-pick").hidden = true;
}
function finishPick(wx, wz) {
  stopPick();
  import("/js/map-places.js").then((m) => m.addPlace(Math.floor(wx), Math.floor(wz), () => refresh()));
}

function warpCard(m) {
  import("/js/map-plot.js").then((mod) => mod.warpCard(m));
}

// Hover: who owns the plot under the pointer.
function hover(sx, sy, wx, wz) {
  const tip = $("map-tip");
  const p = info.players.find((q) => Math.abs(q.x - wx) * view.scale < 14 && Math.abs(q.z - wz) * view.scale < 14);
  const warp = !p && info.markers.find((m) => m.kind === "warp" && Math.abs(m.x - wx) * view.scale < 14 && Math.abs(m.z - wz) * view.scale < 14);
  const spot = !p && !warp && placeNear(wx, wz);
  const plot = !p && !warp && !spot && plotAt(wx, wz);
  const lines = spot ? (spot.town ? [spot.town.name, `Town · ${spot.town.members} member${spot.town.members === 1 ? "" : "s"} · tap for more`]
      : [spot.name, `${spot.kind === "business" && spot.company ? spot.company.name : spot.kind === "landmark" ? "Landmark" : `Place by ${spot.by}`} · tap for more`])
    : p ? [p.name, follow === p.name ? "Following · tap to stop" : "Online now · tap to follow"]
    : warp ? [warp.label, `Warp by ${warp.owner || "a player"} · tap to visit`]
    : !plot ? null
      : plot.kind === "shop" ? [plot.label || "Shop", `Shop${plot.owner ? ` · ${plot.owner}` : ""}`]
        : plot.kind === "area" ? [plot.label || "Area", "Protected area"]
          : plot.apt && plot.available ? [plot.label || "Free apartment", `Apartment, floor y=${plot.floor} · claim it with your Plot Claiming Shovel`]
          : plot.available ? ["Free plot", "Available to claim with /plot claim"]
            : plot.apt && plot.mine && !plot.public ? ["Your apartment", `Floor y=${plot.floor} · private · tap to make it public`]
            : plot.public ? [plot.label || `${plot.owner}'s ${plot.apt ? "apartment" : "plot"}`, `By ${plot.owner} · ${plot.likes || 0} like${plot.likes === 1 ? "" : "s"} · tap to view`]
              : ["Your plot", "Private · tap to make it public"];
  if (!lines) { tip.hidden = true; return; }
  tip.replaceChildren(...lines.map((l, i) => Object.assign(document.createElement(i ? "span" : "b"), { textContent: l })));
  tip.style.left = `${sx}px`;
  tip.style.top = `${sy}px`;
  tip.hidden = false;
}

$("map-3d").addEventListener("click", toggle3d);
let closeShowcase = null;
$("map-showcase").addEventListener("click", async () => {
  if (closeShowcase) { closeShowcase(); return; }
  const m = await import("/js/map-showcase.js");
  document.body.classList.add("map-in-showcase");
  closeShowcase = m.openShowcase(canvas.parentElement, {
    goTo: (x, z, s) => { if (in3d) toggle3d(); goTo(x, z, s); },
    onClose: () => { closeShowcase = null; document.body.classList.remove("map-in-showcase"); },
  });
});
// galaxymc.us/map#showcase opens the Plot Showcase straight away
if (location.hash === "#showcase") setTimeout(() => { if (!closeShowcase && $("map-showcase").offsetParent) $("map-showcase").click(); }, 800);
$("map-add").addEventListener("click", () => (picking ? stopPick() : startPick()));
$("map-pick-cancel").addEventListener("click", stopPick);
$("map-zoom-in").addEventListener("click", () => zoom(1.5));
$("map-zoom-out").addEventListener("click", () => zoom(1 / 1.5));
$("map-home").addEventListener("click", () => {
  setFollow(null);
  const s = info.markers.find((m) => m.kind === "spawn");
  goTo(s ? s.x : 0, s ? s.z : 0, 2);
});
function closeSide() { document.body.classList.remove("map-side-open"); $("map-toggle").setAttribute("aria-expanded", "false"); }
$("map-toggle").addEventListener("click", () => {
  const open = !document.body.classList.contains("map-side-open");
  document.body.classList.toggle("map-side-open", open);
  $("map-toggle").setAttribute("aria-expanded", String(open));
});

new ResizeObserver(resize).observe(canvas);
resize();
refresh();
const refreshTimer = setInterval(refresh, 5000);
requestAnimationFrame(loop);
