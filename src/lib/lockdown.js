// Website lockdown (Control Panel > Server control, owner only): every page shows one screen (a night-sky teaser with the
// owner's title and message and, if set, a countdown), and the API is closed. Only the owners can still use the site (and sign in
// at /community?owner). The Minecraft server is closed to players at the same time (maintenance mode).
import { getDb } from "./db.js";
import { getUser } from "./auth.js";
import { isOwner } from "./names.js";

let cache = { at: 0, value: null };

export async function lockdownState(env) {
  if (Date.now() - cache.at < 15_000 && cache.value) return cache.value;
  let value = { on: false };
  try {
    const [row] = await getDb(env)`SELECT value FROM economy_config WHERE key = 'lockdown'`;
    if (row?.value?.on) value = row.value;
  } catch { /* database trouble: keep the site open */ }
  cache = { at: Date.now(), value };
  return value;
}
export function forgetLockdown() { cache = { at: 0, value: null }; }

// Always reachable: the Minecraft plugin, payments, signing in, and the files pages need.
const OPEN_API = [/^\/api\/plugin\//, /^\/api\/voice\/server$/, /^\/api\/store\/stripe-webhook$/, /^\/api\/store\/printify-webhook$/, /^\/api\/auth\//, /^\/api\/lockdown$/];
const isFile = (p) => /\.(js|mjs|css|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|json|webmanifest|mp3|ogg|txt)$/i.test(p);

// Returns a Response when the request is blocked, or null to carry on.
export async function lockdownGate(request, env, url) {
  const lock = await lockdownState(env);
  if (!lock.on) return null;
  const p = url.pathname;
  if (OPEN_API.some((r) => r.test(p)) || isFile(p)) return null;
  if (p === "/community" && url.searchParams.has("owner")) return null;  // the owner's way to sign in
  const user = await getUser(request, env).catch(() => null);
  if (user && isOwner(env, user.username, user.platform === "bedrock")) return null;
  if (p.startsWith("/api/")) {
    return new Response(JSON.stringify({ ok: false, error: lock.title || "GalaxySMP is closed right now.", locked: true }),
      { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "300" } });
  }
  return new Response(lockPage(lock), { status: 503, headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "300",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
  } });
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function lockPage(lock) {
  const title = esc(lock.title || "GalaxySMP is closed right now");
  const message = esc(lock.message || "We'll be back soon.").replace(/\n/g, "<br>");
  const t = Date.parse(lock.launchAt || "");
  const launch = Number.isFinite(t) ? new Date(t).toISOString() : "";   // only a real date ever reaches the page
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="theme-color" content="#0b1623"><title>${title} · GalaxySMP</title>
<link rel="icon" href="/favicon.png">
<style>
  @font-face { font-family: "Inter Variable"; src: url(/fonts/inter-var.woff2) format("woff2"); font-weight: 100 900; font-display: swap; }
  @font-face { font-family: "Space Grotesk Variable"; src: url(/fonts/space-grotesk-var.woff2) format("woff2"); font-weight: 300 700; font-display: swap; }
  :root { color-scheme: dark; --text: #e8f7f4; --sub: #b6d6d3; --dim: #8bb0b1; --line: rgba(120, 215, 200, .22); --chip: rgba(14, 32, 50, .72); --accent: #86efd6; --btn-glow: rgba(60, 200, 190, .5); --display: "Space Grotesk Variable", "Space Grotesk", system-ui, sans-serif; }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: 28px 18px; position: relative; overflow-x: hidden; isolation: isolate;
    background: radial-gradient(1000px 620px at 6% -8%, rgba(40, 224, 186, .30), transparent 62%), radial-gradient(900px 600px at 98% 4%, rgba(150, 105, 255, .30), transparent 62%),
      radial-gradient(1000px 700px at 78% 108%, rgba(255, 105, 190, .16), transparent 64%), linear-gradient(165deg, #0a2a33 0%, #0c2038 34%, #1a1848 68%, #261452 100%) fixed, #0b1623;
    color: var(--text); font: 16px/1.6 "Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-font-smoothing: antialiased; }
  .cosmos { display: none; position: fixed; inset: 0; width: 100%; height: 100%; z-index: -1; pointer-events: none; }
  /* stars without scripts */
  body::before { content: ""; display: none; position: fixed; inset: 0; z-index: -2; pointer-events: none; opacity: .7;
    background: radial-gradient(1.4px 1.4px at 12% 22%, #fff 50%, transparent 51%), radial-gradient(1.2px 1.2px at 78% 14%, #bfe9ff 50%, transparent 51%), radial-gradient(1.6px 1.6px at 33% 74%, #fff 50%, transparent 51%),
      radial-gradient(1.2px 1.2px at 64% 48%, #d8ccff 50%, transparent 51%), radial-gradient(1.4px 1.4px at 90% 82%, #fff 50%, transparent 51%), radial-gradient(1.2px 1.2px at 48% 30%, #fff 50%, transparent 51%);
    background-size: 430px 430px, 370px 370px, 520px 520px, 310px 310px, 470px 470px, 610px 610px; animation: tw 6s ease-in-out infinite alternate; }
  @keyframes tw { from { opacity: .35; } to { opacity: .8; } }
  main { width: 100%; max-width: 620px; text-align: center; display: flex; flex-direction: column; align-items: center; }
  .logo { width: min(240px, 62vw); height: auto; filter: drop-shadow(0 0 22px rgba(60, 220, 190, .35)); margin-bottom: 8px; }
  .orb { position: relative; width: 150px; aspect-ratio: 1; margin: 26px 0 34px; animation: float 9s ease-in-out infinite; }
  @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
  .orb::before { content: ""; position: absolute; inset: -34%; border-radius: 50%; background: radial-gradient(circle, rgba(47, 208, 170, .40), rgba(106, 79, 220, .22) 42%, transparent 68%); filter: blur(8px); z-index: -1; }
  .planet { position: absolute; inset: 0; border-radius: 50%; overflow: hidden;
    background: radial-gradient(circle at 30% 26%, #d6fff3 0, #7cf0d2 12%, #2fb6d8 34%, #4a5fe0 58%, #3a2a8c 82%, #150f40 100%);
    box-shadow: inset -22px -16px 46px rgba(6, 8, 36, .9), inset 7px 5px 20px rgba(200, 255, 240, .35), 0 0 50px rgba(47, 208, 170, .42), 0 0 110px rgba(106, 79, 220, .32); }
  .planet::before { content: ""; position: absolute; inset: -10%; mix-blend-mode: soft-light; animation: drift 40s linear infinite;
    background: repeating-linear-gradient(172deg, transparent 0 14px, rgba(255, 255, 255, .07) 14px 22px, transparent 22px 40px), radial-gradient(ellipse 60% 22% at 40% 38%, rgba(255, 255, 255, .18), transparent 70%); }
  @keyframes drift { to { transform: translateX(-14%) rotate(2deg); } }
  .ring { position: absolute; left: -38%; right: -38%; top: 50%; height: 30%; transform: translateY(-50%) rotate(-16deg); border-radius: 50%; pointer-events: none; }
  .ring::before { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 3px solid transparent;
    background: linear-gradient(100deg, rgba(124, 240, 210, 0), rgba(124, 240, 210, .9) 30%, rgba(169, 139, 255, .95) 70%, rgba(169, 139, 255, 0)) border-box;
    -webkit-mask: linear-gradient(#000 0 0) padding-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; filter: drop-shadow(0 0 8px rgba(124, 240, 210, .55)); }
  .ring.back { z-index: -1; } .ring.front { z-index: 2; clip-path: inset(50% 0 0 0); }
  .pill { display: inline-flex; align-items: center; gap: 8px; padding: 7px 14px 7px 11px; border-radius: 999px; border: 1px solid var(--line); background: var(--chip);
    backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); font-size: .8rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--accent); margin-bottom: 20px; }
  .pill svg { width: 14px; height: 14px; }
  h1 { margin: 0 0 14px; font: 700 clamp(2rem, 7.4vw, 3.4rem)/1.05 var(--display); letter-spacing: -.035em; overflow-wrap: anywhere; text-wrap: balance;
    background: linear-gradient(100deg, #ffffff 15%, #aef5e3 55%, #c9b8ff); -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent; }
  p { margin: 0; color: var(--sub); font-size: clamp(1rem, 2.6vw, 1.15rem); overflow-wrap: anywhere; max-width: 34em; }
  .count { margin-top: 34px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; width: min(100%, 460px); }
  .count[hidden] { display: none; }
  .count div { padding: 16px 6px 12px; border-radius: 18px; border: 1px solid var(--line); background: linear-gradient(165deg, rgba(40, 214, 178, .10), rgba(14, 32, 50, .82) 55%, rgba(106, 79, 220, .14)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .07); }
  .count b { display: block; font: 700 clamp(1.7rem, 7vw, 2.5rem)/1 var(--display); letter-spacing: -.03em; font-variant-numeric: tabular-nums;
    background: linear-gradient(100deg, #7cf0d2, #6fd0ff 48%, #b49bff); -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent; }
  .count span { display: block; margin-top: 6px; font-size: .7rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--dim); }
  .opens { margin-top: 16px; font-size: .95rem; color: var(--dim); }
  .opens:empty { display: none; }
  .soon { margin-top: 30px; padding: 14px 22px; border-radius: 999px; border: 1px solid var(--line); background: var(--chip); font: 600 1.05rem var(--display); color: var(--accent); }
  footer { margin-top: 44px; font-size: .84rem; color: var(--dim); display: flex; gap: 10px; align-items: center; justify-content: center; }
  footer a { color: var(--dim); text-underline-offset: 3px; } footer a:hover { color: var(--text); }
  @media (prefers-color-scheme: light) {
    :root { color-scheme: light; --text: #3a2a55; --sub: #5a4777; --dim: #75638f; --line: #f1cfe5; --chip: rgba(255, 255, 255, .78); --accent: #b02a7a; }
    body { background: radial-gradient(900px 600px at 4% -6%, rgba(255, 150, 205, .55), transparent 62%), radial-gradient(900px 600px at 98% 2%, rgba(150, 195, 255, .55), transparent 62%),
      radial-gradient(900px 640px at 60% 108%, rgba(190, 160, 255, .45), transparent 64%), linear-gradient(165deg, #ffe4f2 0%, #f3e6ff 40%, #e2f0ff 74%, #e6fbf2 100%) fixed, #fdf1f8; }
    .logo { filter: drop-shadow(0 6px 16px rgba(200, 90, 170, .35)); }
    .orb::before { background: radial-gradient(circle, rgba(255, 130, 200, .45), rgba(170, 130, 255, .25) 42%, transparent 68%); }
    .planet { background: radial-gradient(circle at 30% 26%, #fff0f8 0, #ffb3dc 14%, #d27be8 38%, #8a7cf0 62%, #5a6ee0 100%);
      box-shadow: inset -20px -14px 40px rgba(90, 60, 170, .45), inset 7px 5px 20px rgba(255, 255, 255, .6), 0 0 50px rgba(224, 72, 159, .35), 0 0 110px rgba(111, 124, 242, .3); }
    .ring::before { background: linear-gradient(100deg, rgba(224, 72, 159, 0), rgba(224, 72, 159, .85) 30%, rgba(111, 124, 242, .9) 70%, rgba(111, 124, 242, 0)) border-box; filter: drop-shadow(0 0 8px rgba(224, 72, 159, .4)); }
    h1 { background: linear-gradient(100deg, #e0489f 10%, #b45fe0 55%, #6f7cf2); -webkit-background-clip: text; background-clip: text; }
    .count div { background: linear-gradient(165deg, rgba(255, 255, 255, .95), rgba(255, 238, 248, .9)); box-shadow: 0 14px 30px -22px rgba(190, 90, 160, .5); }
    .count b { background: linear-gradient(100deg, #e0489f, #7a6cf0); -webkit-background-clip: text; background-clip: text; }
  }
  @media (prefers-reduced-motion: reduce) { .orb, .planet::before, body::before { animation: none; } }
</style></head>
<body>
<canvas class="cosmos" aria-hidden="true"></canvas>
<main>
  <img class="logo" src="/img/wordmark.png" alt="GalaxySMP" width="582" height="101">
  <div class="orb" aria-hidden="true"><span class="ring back"></span><div class="planet"></div><span class="ring front"></span></div>
  <span class="pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10.5" width="16" height="10.5" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/></svg>Closed for now</span>
  <h1>${title}</h1>
  <p>${message}</p>
  ${launch ? `<div class="count" data-launch="${launch}" hidden><div><b data-u="d">00</b><span>days</span></div><div><b data-u="h">00</b><span>hours</span></div><div><b data-u="m">00</b><span>minutes</span></div><div><b data-u="s">00</b><span>seconds</span></div></div>
  <p class="opens" data-opens></p>` : ""}
  <footer><span>GalaxySMP</span><span aria-hidden="true">·</span><a href="/community?owner">Owner sign-in</a></footer>
</main>
<script type="module" src="/js/cosmos.js"></script>
<script type="module" src="/js/lock.js"></script>
</body></html>`;
}
