import { FONT, canvasToBlob, roundedRect } from "../lib/canvas.js?v=20261231013";
import { HASHTAG, downloadBlob, shareFile } from "../lib/files.js?v=20261231013";
import { COOL_PERFECT, isCoolPerfect, isNoPlay, medalInfo, storedCurrentMedalCode } from "../lib/medals.js?v=20261231013";

export const BG = "#fffaf0",
  PANEL = "#fffdf6",
  INK = "#142b67",
  MUTED = "#69789d",
  LINE = "#3153a0",
  ACCENT = "#ffd851",
  PINK = "#ff789a";

const TARGET_BYTES = 1024 * 1024;
const imgCache = new Map();
const trimCache = new WeakMap();
export const escFile = (v) =>
  String(v || "player")
    .replace(/[\\/:*?"<>|\s]+/g, "_")
    .slice(0, 60) || "player";

export function text(ctx, value, x, y, size = 28, weight = 700, color = INK, align = "left", baseline = "middle") {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(String(value ?? ""), x, y);
}

async function fetchBitmap(url) {
  const controller = new AbortController(),
    timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(url, { mode: "cors", cache: "force-cache", signal: controller.signal });
    if (!response.ok) throw new Error(String(response.status));
    return await createImageBitmap(await response.blob());
  } finally {
    clearTimeout(timeout);
  }
}

export async function loadImage(url) {
  if (!url) return null;
  if (imgCache.has(url)) return imgCache.get(url);
  const promise = (async () => {
    try {
      return await fetchBitmap(url);
    } catch {
      try {
        const parsed = new URL(url, location.href);
        if (parsed.origin === location.origin) return null;
        return await fetchBitmap(`https://wsrv.nl/?url=${encodeURIComponent(parsed.href)}&output=png`);
      } catch {
        return null;
      }
    }
  })();
  imgCache.set(url, promise);
  return promise;
}

function contain(ctx, img, x, y, w, h) {
  if (!img) return false;
  const scale = Math.min(w / img.width, h / img.height),
    dw = img.width * scale,
    dh = img.height * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  return true;
}

function trimBounds(img) {
  if (!img) return null;
  if (trimCache.has(img)) return trimCache.get(img);
  const c = document.createElement("canvas"),
    w = img.width,
    h = img.height;
  c.width = w;
  c.height = h;
  const cx = c.getContext("2d", { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  try {
    const data = cx.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
  } catch {}
  const bounds =
    maxX >= minX && maxY >= minY ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : { x: 0, y: 0, w, h };
  trimCache.set(img, bounds);
  return bounds;
}

function containTrimmed(ctx, img, x, y, w, h) {
  if (!img) return false;
  const b = trimBounds(img),
    scale = Math.min(w / b.w, h / b.h),
    dw = b.w * scale,
    dh = b.h * scale;
  ctx.drawImage(img, b.x, b.y, b.w, b.h, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  return true;
}

export function containTrimmedSharp(ctx, img, x, y, w, h) {
  if (!img) return false;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const ok = containTrimmed(ctx, img, x, y, w, h);
  ctx.restore();
  return ok;
}

function effectiveMedal(row, useCurrent = false) {
  const code = useCurrent ? storedCurrentMedalCode(row) : row.medal_code;
  const score = useCurrent ? row.version_score : row.score;
  return isCoolPerfect(score) ? COOL_PERFECT : medalInfo(code);
}

export function medalFallback(ctx, label, x, y, size) {
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.rotate(Math.PI / 4);
  roundedRect(ctx, -size * 0.31, -size * 0.31, size * 0.62, size * 0.62, 8, "#f5e8ad", LINE, 3);
  ctx.restore();
  text(ctx, label === "－　未プレー" ? "－" : label.slice(0, 2), x + size / 2, y + size / 2, 15, 900, INK, "center");
}

export async function drawMedal(ctx, row, x, y, size, useCurrent = false) {
  const info = effectiveMedal(row, useCurrent),
    code = useCurrent ? storedCurrentMedalCode(row) : row.medal_code,
    score = useCurrent ? row.version_score : row.score;
  if (String(code || "none").toLowerCase() === "none" && !isCoolPerfect(score)) {
    const isUnplayed = useCurrent
      ? Number(row.version_score) <= 0 && String(storedCurrentMedalCode(row) || "none").toLowerCase() === "none"
      : isNoPlay(row);
    if (isUnplayed) {
      text(ctx, "NO", x + size / 2, y + size / 2 - 6, Math.max(8, Math.floor(size * 0.28)), 800, MUTED, "center");
      text(ctx, "PLAY", x + size / 2, y + size / 2 + 7, Math.max(8, Math.floor(size * 0.24)), 800, MUTED, "center");
      return;
    }
    text(ctx, "－", x + size / 2, y + size / 2, 26, 700, MUTED, "center");
    return;
  }
  const img = await loadImage(info.url);
  if (!containTrimmedSharp(ctx, img, x, y, size, size)) medalFallback(ctx, info.label, x, y, size);
}

function fitLine(ctx, value, x, y, maxWidth, maxSize = 13, minSize = 8, weight = 800, color = INK) {
  const raw = String(value || "").trim() || "NO IMAGE";
  let size = maxSize;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(raw).width <= maxWidth) break;
    size--;
  }
  let shown = raw;
  ctx.font = `${weight} ${size}px ${FONT}`;
  if (ctx.measureText(shown).width > maxWidth) {
    while (shown.length > 1 && ctx.measureText(`${shown}…`).width > maxWidth) shown = shown.slice(0, -1);
    shown += shown === raw ? "" : "…";
  }
  ctx.fillStyle = color;
  ctx.fillText(shown, x, y);
}

export async function drawBanner(ctx, row, x, y, w, h, stroke = true) {
  roundedRect(ctx, x, y, w, h, 5, "#f5f0df", null, 0);
  const img = await loadImage(row.banner_url);
  if (!contain(ctx, img, x, y, w, h)) fitLine(ctx, row.title, x + w / 2, y + h / 2, w - 10, 12, 8, 800, MUTED);
  if (stroke) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = LINE;
    ctx.strokeRect(x, y, w, h);
  }
}

export function header(ctx, title, subtitle, username, width) {
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, 0, width, 84);
  ctx.beginPath();
  ctx.arc(32, 42, 23, 0, Math.PI * 2);
  ctx.fillStyle = PINK;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = INK;
  ctx.stroke();
  text(ctx, "♪", 32, 42, 29, 900, "#fff", "center");
  text(ctx, "pop'n Score Manager", 62, 33, 22, 900, INK);
  text(ctx, username || "PLAYER", 62, 59, 14, 700, MUTED);
  text(ctx, title, width - 28, 32, 25, 900, INK, "right");
  text(ctx, subtitle, width - 28, 59, 14, 700, MUTED, "right");
}

export function footer(ctx, width, height) {
  text(ctx, HASHTAG, width - 36, height - 25, 16, 800, MUTED, "right");
}

export async function preload(rows, extraUrls = [], useCurrent = false) {
  const urls = new Set([COOL_PERFECT.url, ...extraUrls]);
  for (const row of rows) {
    if (row.banner_url) urls.add(row.banner_url);
    const m = effectiveMedal(row, useCurrent);
    if (m.url) urls.add(m.url);
  }
  const list = [...urls];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(12, list.length) }, async () => {
      while (i < list.length) await loadImage(list[i++]);
    }),
  );
}

export function canvas(width, height) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);
  return [c, ctx];
}

// JPEG under about 1 MB: lower the quality step by step until it fits.
export async function jpegBlob(canvas) {
  let quality = 0.86,
    blob = null;
  for (let i = 0; i < 5; i++) {
    blob = await canvasToBlob(canvas, "image/jpeg", quality);
    if (blob.size <= TARGET_BYTES || quality <= 0.58) break;
    quality -= 0.07;
  }
  return blob;
}

export async function shareBlob(blob, filename, title) {
  const result = await shareFile(new File([blob], filename, { type: blob.type }), title);
  if (result) return result;
  downloadBlob(blob, filename);
  return "downloaded";
}
