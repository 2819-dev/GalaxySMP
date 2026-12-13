// Share links for companies: biz.galaxymc.us/share/<id> shows a rich preview in chats and then opens the company in the app.
import { getDb } from "../lib/db.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function sharePage(request, env, url) {
  const id = Number((/^\/share\/(\d{1,12})$/.exec(url.pathname) || [])[1]);
  let title = "Galaxy Business", desc = "Start a company, trade shares and do business on GalaxySMP.";
  if (id) {
    const [c] = await getDb(env)`SELECT name, ticker, tagline, description, visibility, status FROM companies WHERE id = ${id}`;
    if (c && c.visibility !== "private" && c.status === "active") {   // private companies never show up in previews
      title = `${c.name} (${c.ticker}) on Galaxy Business`;
      desc = String(c.tagline || c.description || "A company on Galaxy Business.").slice(0, 160);
    }
  }
  const origin = url.origin;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${origin}/biz/icon-512.png"><meta name="twitter:card" content="summary">
<meta http-equiv="refresh" content="0;url=${origin}/#/c/${id || 0}"></head><body style="font:16px system-ui;background:#0b0e1a;color:#eef"><p style="padding:24px">Opening Galaxy Business… <a style="color:#9ab" href="${origin}/#/c/${id || 0}">Tap here if nothing happens</a>.</p></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "Referrer-Policy": "no-referrer" } });
}
