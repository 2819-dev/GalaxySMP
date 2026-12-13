// Share a company: draws a clean card (a picture) and shares it with a link, or saves it. Private companies can't be shared.
const W = 1200, H = 630;

function wrap(ctx, text, x, y, maxW, lineH, maxLines) {
  const words = String(text).split(/\s+/); let line = "", n = 0;
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, y); y += lineH; line = w; if (++n >= maxLines - 1) { line = ""; break; } } else line = t;
  }
  if (line) ctx.fillText(n >= maxLines - 1 && words.length > 1 ? line : line, x, y);
}

export async function companyCard(c, extra = {}) {
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#0b0e1a"); bg.addColorStop(1, "#1b2050");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.85, H * 0.1, 10, W * 0.85, H * 0.1, 520); glow.addColorStop(0, "rgba(124,140,255,.35)"); glow.addColorStop(1, "rgba(124,140,255,0)");
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(255,255,255,.06)"; g.beginPath(); g.roundRect(60, 60, W - 120, H - 120, 36); g.fill();
  g.font = "700 84px system-ui, sans-serif"; g.fillStyle = "#fff"; g.textBaseline = "alphabetic";
  g.fillText(c.emoji || "🏢", 110, 190);
  g.font = "700 64px system-ui, sans-serif"; g.fillText(String(c.name).slice(0, 26), 230, 175);
  g.font = "600 30px system-ui, sans-serif"; g.fillStyle = "#a9b4ff"; g.fillText(`${c.ticker}${c.tier ? `  ·  ${c.tier}` : ""}`, 232, 222);
  g.font = "400 36px system-ui, sans-serif"; g.fillStyle = "#cfd5ef";
  wrap(g, c.tagline || c.description || "A company on Galaxy Business", 110, 310, W - 220, 48, 3);
  const price = `$${(c.price / 100).toFixed(2)}`;
  g.font = "700 76px system-ui, sans-serif"; g.fillStyle = "#fff"; g.fillText(price, 110, 500);
  const up = c.change24 >= 0;
  g.font = "700 36px system-ui, sans-serif"; g.fillStyle = up ? "#34d399" : "#f87171"; g.fillText(`${up ? "+" : ""}${(c.change24 * 100).toFixed(1)}% today`, 420, 498);
  if (extra.rating) { g.fillStyle = "#fbbf24"; g.fillText(`${extra.rating.toFixed(1)} ★`, 760, 498); }
  g.font = "600 28px system-ui, sans-serif"; g.fillStyle = "#8089aa"; g.fillText("Galaxy Business · biz.galaxymc.us", 110, 560);
  return new Promise((res) => cv.toBlob(res, "image/png"));
}

export async function shareCompany(c, { toast, rating } = {}) {
  if (c.visibility === "private") { toast?.("Private companies can't be shared."); return; }
  const url = `https://biz.galaxymc.us/share/${c.id}`;
  const text = `${c.name} (${c.ticker}) on Galaxy Business`;
  try {
    const blob = await companyCard(c, { rating });
    const file = blob ? new File([blob], `${c.ticker}.png`, { type: "image/png" }) : null;
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: text, text, url }); return; }
    if (navigator.share) { await navigator.share({ title: text, text, url }); return; }
    await navigator.clipboard.writeText(url);
    toast?.("Link copied.");
    if (blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${c.ticker}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  } catch (e) { if (e?.name !== "AbortError") toast?.("Couldn't share right now."); }
}
