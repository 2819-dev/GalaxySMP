// Cleans up an uploaded picture for the logo maker: takes away a plain background (white paper behind a logo) and cuts off empty edges.
// cleanPicture(canvas, bitmap, { cut, trim }) draws the result on the canvas.
export function cleanPicture(cv, bmp, { cut = false, trim = false } = {}) {
  const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)), W = Math.max(1, Math.round(bmp.width * k)), H = Math.max(1, Math.round(bmp.height * k));
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d", { willReadFrequently: true }); c.imageSmoothingQuality = "high"; c.drawImage(bmp, 0, 0, W, H);
  if (!cut && !trim) return cv;
  const img = c.getImageData(0, 0, W, H), d = img.data, bg = edgeColor(d, W, H);
  const off = (i) => (d[i + 3] < 12 ? 0 : Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2])));
  if (cut) {   // from the edges inwards, so the same color inside the logo stays
    const seen = new Uint8Array(W * H), todo = [];
    const go = (p) => { if (!seen[p]) { seen[p] = 1; if (off(p * 4) < 60) todo.push(p); } };
    for (let x = 0; x < W; x++) { go(x); go((H - 1) * W + x); } for (let y = 0; y < H; y++) { go(y * W); go(y * W + W - 1); }
    while (todo.length) {
      const p = todo.pop(), i = p * 4, o = off(i), x = p % W;
      d[i + 3] = Math.min(d[i + 3], o < 24 ? 0 : Math.round(((o - 24) / 36) * 255));   // a soft edge
      if (o >= 24) continue;
      if (x) go(p - 1); if (x < W - 1) go(p + 1); if (p >= W) go(p - W); if (p < W * (H - 1)) go(p + W);
    }
    c.putImageData(img, 0, 0);
  }
  if (trim) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (d[i + 3] > 12 && (cut || off(i) > 24)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 - x0 > 15 && y1 - y0 > 15) { const part = c.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1); cv.width = part.width; cv.height = part.height; c.putImageData(part, 0, 0); }
  }
  return cv;
}
// the middle color of the four corners (one odd corner doesn't change it)
function edgeColor(d, W, H) {
  const at = [0, W - 1, (H - 1) * W, H * W - 1].map((p) => [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
  return [0, 1, 2].map((n) => { const v = at.map((a) => a[n]).sort((a, b) => a - b); return (v[1] + v[2]) / 2; });
}
