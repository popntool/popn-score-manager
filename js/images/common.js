import { canvasToBlob } from "../lib/canvas.js?v=20270101002";
import { CHART_COLORS, CHART_LABELS } from "../lib/charts.js?v=20270101002";
import { HASHTAG, downloadBlob, shareFile } from "../lib/files.js?v=20270101002";
import { COOL_PERFECT, isCoolPerfect, medalInfo } from "../lib/medals.js?v=20270101002";
import { rankFromScore, rankImageUrl } from "../lib/rating.js?v=20270101002";

// Share images repeat the look of the site: edge-to-edge banner rows in the user's light or dark theme.
// Same values as css/base.css and css/score-card.css (canvas images cannot read CSS variables).
const THEMES = {
  light: {
    page: "#ffffff",
    surface: "#f1f2f4",
    text: "#111318",
    muted: "#5d6370",
    line: "#e3e5ea",
    noMedal: "#b3b8c2",
    noPlay: "#dcdfe5",
    veil: "255, 255, 255",
    veilStops: [0.6, 0.7, 0.93],
    veilFoot: 0.86,
    cardMuted: "#434955",
    gold: "#6b4400",
  },
  dark: {
    page: "#0c0e13",
    surface: "#1f232c",
    text: "#f4f5f7",
    muted: "#a3a9b6",
    line: "#2b303b",
    noMedal: "#6f7685",
    noPlay: "#3a404d",
    veil: "8, 10, 16",
    veilStops: [0.62, 0.72, 0.9],
    veilFoot: 0.62,
    cardMuted: "#d9dce3",
    gold: "#ffcf40",
  },
};
export const theme = () => THEMES[document.documentElement.dataset.theme === "dark" ? "dark" : "light"];

export const CARD_W = 400,
  CARD_H = 100,
  GAP = 4,
  HEADER_H = 92,
  FOOTER_H = 44,
  PAD = 20;

const TARGET_BYTES = 2.5 * 1024 * 1024;
const FONT = 'system-ui, -apple-system, "Segoe UI", "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif';
const NUMBER_FONT = `"Barlow Semi Condensed", ${FONT}`;

export const escFile = (v) =>
  String(v || "player")
    .replace(/[\\/:*?"<>|\s]+/g, "_")
    .slice(0, 60) || "player";

const fontOf = ({ size = 14, weight = 700, number = false }) =>
  `${weight} ${size}px ${number ? NUMBER_FONT : FONT}`;
function measure(ctx, value, style) {
  ctx.font = fontOf(style);
  return ctx.measureText(String(value)).width;
}

// Draws one line centred on y and returns its width. A width limit shortens the text with "…".
export function text(ctx, value, x, y, options = {}) {
  const { size = 14, weight = 700, color = theme().text, align = "left", number = false, maxWidth = 0 } = options;
  let shown = String(value ?? "");
  ctx.font = fontOf({ size, weight, number });
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  if (maxWidth && ctx.measureText(shown).width > maxWidth) {
    const letters = [...shown];
    while (letters.length > 1 && ctx.measureText(`${letters.join("")}…`).width > maxWidth) letters.pop();
    shown = `${letters.join("")}…`;
  }
  ctx.fillText(shown, x, y + size * 0.36);
  return ctx.measureText(shown).width;
}

// A small label followed by a figure, ending at the right edge x. Returns where it starts.
export function labelledRight(ctx, label, value, x, y, { size = 14, color = theme().text } = {}) {
  const width = text(ctx, value, x, y, { size, color, align: "right", number: true });
  const labelWidth = text(ctx, label, x - width - 4, y, {
    size: 11,
    weight: 500,
    color: theme().cardMuted,
    align: "right",
  });
  return x - width - 4 - labelWidth;
}

const imageCache = new Map();
async function fetchBitmap(url) {
  const response = await fetch(url, { mode: "cors", cache: "force-cache", signal: AbortSignal.timeout(6500) });
  if (!response.ok) throw new Error(String(response.status));
  return createImageBitmap(await response.blob());
}

// Resolves to null when the image cannot be read. Other sites' images go through a proxy if they refuse.
export function loadImage(url) {
  if (!url) return Promise.resolve(null);
  if (!imageCache.has(url))
    imageCache.set(
      url,
      fetchBitmap(url).catch(() => {
        const parsed = new URL(url, location.href);
        if (parsed.origin === location.origin) return null;
        return fetchBitmap(`https://wsrv.nl/?url=${encodeURIComponent(parsed.href)}&output=png`).catch(() => null);
      }),
    );
  return imageCache.get(url);
}

export async function preload(urls) {
  const list = [...new Set(urls)].filter(Boolean);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(12, list.length) }, async () => {
      while (next < list.length) await loadImage(list[next++]);
    }),
  );
}

const codeOf = (code) => String(code || "none").toLowerCase();
const medalOf = ({ score, code }) => (isCoolPerfect(score) ? COOL_PERFECT : medalInfo(codeOf(code)));
export const recordUrls = (record) => [medalOf(record).url, rankImageUrl(rankFromScore(record.score, record.code))];
export const isUnplayed = ({ score, code }) => !(Number(score) > 0) && codeOf(code) === "none";

function contain(ctx, image, x, y, w, h) {
  const scale = Math.min(w / image.width, h / image.height),
    dw = image.width * scale,
    dh = image.height * scale;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

export async function drawMedal(ctx, record, x, y, size) {
  const info = medalOf(record),
    image = await loadImage(info.url);
  if (image) contain(ctx, image, x, y, size, size);
  else
    text(ctx, info.url ? info.label.slice(0, 2) : "－", x + size / 2, y + size / 2, {
      size: size * 0.5,
      align: "center",
      color: theme().cardMuted,
    });
}

async function drawRank(ctx, record, x, y, w, h) {
  const image = await loadImage(rankImageUrl(rankFromScore(record.score, codeOf(record.code))));
  if (image) contain(ctx, image, x, y, w, h);
}

// The banner in full, over the same banner enlarged under a veil.
export async function drawBannerRow(ctx, row, x, y, w, h, banner, footHeight = 0) {
  const colors = theme(),
    image = await loadImage(row.banner_url);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = colors.surface;
  ctx.fillRect(x, y, w, h);
  if (image) {
    const scale = Math.max((w * 1.25) / image.width, (h * 1.2) / image.height),
      dw = image.width * scale,
      dh = image.height * scale;
    ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }
  const veil = ctx.createLinearGradient(x, 0, x + w, 0),
    [left, middle, right] = colors.veilStops,
    edge = (banner.x + banner.w) / w;
  veil.addColorStop(0, `rgba(${colors.veil}, ${left})`);
  veil.addColorStop(Math.max(0, edge - 0.08), `rgba(${colors.veil}, ${middle})`);
  veil.addColorStop(Math.min(1, edge + 0.03), `rgba(${colors.veil}, ${right})`);
  ctx.fillStyle = veil;
  ctx.fillRect(x, y, w, h);
  if (footHeight) {
    ctx.fillStyle = `rgba(${colors.veil}, ${colors.veilFoot})`;
    ctx.fillRect(x, y + h - footHeight, w, footHeight);
  }
  ctx.restore();
  if (image) contain(ctx, image, x + banner.x, y + banner.y, banner.w, banner.h);
  else {
    ctx.fillStyle = colors.line;
    ctx.fillRect(x + banner.x, y + banner.y, banner.w, banner.h);
    text(ctx, row.title || "NO IMAGE", x + banner.x + banner.w / 2, y + banner.y + banner.h / 2, {
      size: 11,
      align: "center",
      color: colors.cardMuted,
      maxWidth: banner.w - 12,
    });
  }
}

// One song in the layout of the score list. `top` draws the line above the score, `side` the space
// to the right of the names, which are cut `sideWidth` before the edge.
export async function drawSongCard(ctx, row, record, x, y, { top, side, sideWidth }) {
  const colors = theme(),
    right = x + CARD_W - 10;
  await drawBannerRow(ctx, row, x, y, CARD_W, CARD_H, { x: 10, y: 7, w: 206, h: 49 }, 38);
  await top(x + CARD_W - 172, right, y + 14.5);
  if (isUnplayed(record)) text(ctx, "NO PLAY", right, y + 41, { align: "right", color: colors.cardMuted });
  else {
    const width = text(ctx, String(Number(record.score) || 0), right, y + 41, {
      size: 32,
      align: "right",
      number: true,
    });
    const medals = right - Math.max(84, width) - 8;
    await drawRank(ctx, record, medals - 34, y + 28.5, 34, 25);
    await drawMedal(ctx, record, medals - 64, y + 28, 26);
  }
  ctx.fillStyle = CHART_COLORS[row.chart] || colors.line;
  ctx.fillRect(x + 10, y + 71, 50, 20);
  text(ctx, `${CHART_LABELS[row.chart] || row.chart} ${Number(row.level) || "－"}`, x + 35, y + 81, {
    align: "center",
    number: true,
    color: "#141414",
  });
  const maxWidth = CARD_W - 68 - sideWidth;
  text(ctx, row.genre, x + 68, y + 72, { size: 11, weight: 500, color: colors.cardMuted, maxWidth });
  text(ctx, row.title, x + 68, y + 87, { size: 13, maxWidth });
  await side(right, y);
}

function drawMark(ctx, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = theme().text;
  ctx.lineWidth = 7;
  ctx.stroke(new Path2D("M3.5 13V36"));
  ctx.beginPath();
  ctx.arc(13, 13, 9.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(13, 13, 4, 0, Math.PI * 2);
  ctx.fillStyle = "#e9478e";
  ctx.fill();
  ctx.restore();
}

// Same values as --clear-* in css/score-list.css.
const CLEAR_COLORS = {
  perfect: "#e8a800",
  "full-combo": "#8f9aa8",
  clear: "#d0605e",
  easy: "#2fa863",
  failed: "#41678a",
};
function clearFill(ctx, key, x, w) {
  if (key !== "cool-perfect") return CLEAR_COLORS[key] || (key === "no-play" ? theme().noPlay : theme().noMedal);
  const gradient = ctx.createLinearGradient(x, 0, x + w, 0);
  ["#35c9b5", "#a5d64a", "#f7b13c", "#f2689f", "#8d7bf0"].forEach((color, i) => gradient.addColorStop(i / 4, color));
  return gradient;
}

// The medal bar of the score list; `total` is the number of charts the full width stands for.
export function drawClearBar(ctx, groups, x, y, w, h, total) {
  ctx.fillStyle = theme().surface;
  ctx.fillRect(x, y, w, h);
  let left = x;
  for (const { key, count } of groups) {
    const width = (w * count) / total;
    ctx.fillStyle = clearFill(ctx, key, left, width);
    ctx.fillRect(left, y, Math.max(1, width - 1.5), h);
    left += width;
  }
}

export function drawClearLegend(ctx, groups, x, y) {
  for (const { key, label, count } of groups) {
    ctx.fillStyle = clearFill(ctx, key, x, 11);
    ctx.fillRect(x, y - 5.5, 11, 11);
    const labelWidth = text(ctx, label, x + 16, y, { size: 13, weight: 500, color: theme().muted });
    x +=
      16 + labelWidth + 6 + text(ctx, count.toLocaleString("ja-JP"), x + 22 + labelWidth, y, { size: 18, number: true });
    x += 26;
  }
}

// Heading of one medal column: its image, "－" or NO PLAY.
export async function drawMedalIcon(ctx, item, center, y, size) {
  const color = theme().muted,
    image = item.url ? await loadImage(item.url) : null;
  if (image) contain(ctx, image, center - size / 2, y - size / 2, size, size);
  else if (item.type === "no-play") {
    text(ctx, "NO", center, y - 5.5, { size: 10, align: "center", color });
    text(ctx, "PLAY", center, y + 5.5, { size: 10, align: "center", color });
  } else text(ctx, item.label ? item.label.slice(0, 2) : "－", center, y, { align: "center", color });
}

// Logo mark, title and player on the left; the figures, as [label, value, change], on the right.
export function drawHeader(ctx, width, { title, note, figures = [] }) {
  const colors = theme();
  drawMark(ctx, PAD, 24, 1.25);
  let right = width - PAD;
  for (const [label, value, change] of [...figures].reverse()) {
    const labelStyle = { size: 13, weight: 500, color: colors.muted },
      valueStyle = { size: 34, number: true },
      changeStyle = { size: 20, number: true, color: colors.gold };
    const valueWidth = measure(ctx, value, valueStyle),
      left =
        right -
        Math.max(measure(ctx, label, labelStyle), valueWidth + (change ? 8 + measure(ctx, change, changeStyle) : 0));
    text(ctx, label, left, 26, labelStyle);
    text(ctx, value, left, 56, valueStyle);
    if (change) text(ctx, change, left + valueWidth + 8, 60, changeStyle);
    right = left - 28;
  }
  text(ctx, title, PAD + 48, 35, { size: 22, maxWidth: right - PAD - 48 });
  text(ctx, note, PAD + 48, 61, { size: 14, weight: 500, color: colors.muted, maxWidth: right - PAD - 48 });
}

export function drawFooter(ctx, width, height, page = "") {
  const color = theme().muted,
    y = height - FOOTER_H / 2;
  text(ctx, `Pop'n Score Manager${page ? `　${page}` : ""}`, PAD, y, { color });
  text(ctx, HASHTAG, width - PAD, y, { align: "right", color });
}

// The drawing uses the site's CSS pixels; `scale` makes the file larger.
export async function createCanvas(width, height, scale = 1.25) {
  await document.fonts.load('700 16px "Barlow Semi Condensed"').catch(() => {});
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = theme().page;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = "high";
  return [canvas, ctx];
}

// Lower the quality step by step until the file is small enough to post.
export async function jpegBlob(canvas) {
  let blob = null;
  for (let quality = 0.9; quality > 0.6; quality -= 0.08) {
    blob = await canvasToBlob(canvas, "image/jpeg", quality);
    if (blob.size <= TARGET_BYTES) break;
  }
  return blob;
}

export async function shareBlob(blob, filename, title) {
  const result = await shareFile(new File([blob], filename, { type: blob.type }), title);
  if (result) return result;
  downloadBlob(blob, filename);
  return "downloaded";
}
