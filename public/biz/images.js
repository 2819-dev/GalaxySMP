// Pick a picture, shrink it in the browser and upload it. Returns { id, url, w, h } (url works in <img src>), or null if cancelled.
import { postJson } from "/js/dialog.js";

export function pickImage({ maxEdge = 1280, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/png,image/jpeg,image/webp";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try { resolve(await uploadFile(file, { maxEdge, quality })); } catch (e) { reject(e); }
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

export async function uploadFile(file, { maxEdge = 1280, quality = 0.82 } = {}) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Pictures must be JPEG, WebP or PNG.");
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  cv.getContext("2d").drawImage(bmp, 0, 0, w, h);
  let blob = await new Promise((r) => cv.toBlob(r, "image/webp", quality));
  if (!blob || blob.type !== "image/webp") blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", quality));
  let q = quality;
  while (blob.size > 380 * 1024 && q > 0.4) { q -= 0.12; blob = await new Promise((r) => cv.toBlob(r, blob.type, q)); }
  const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  return postJson("/api/biz/images", { mime: blob.type, data, width: w, height: h });
}
