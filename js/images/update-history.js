import { currentChanges } from "../api/update-history.js?v=20261231008";
import { FONT, canvasToBlob, roundedRect } from "../lib/canvas.js?v=20261231008";
import { CHART_COLORS, CHART_LABELS } from "../lib/charts.js?v=20261231008";
import { downloadBlob, shareFile } from "../lib/files.js?v=20261231008";
import { formatDateTime } from "../lib/format.js?v=20261231008";
import { medalInfo } from "../lib/medals.js?v=20261231008";
import { rankImageUrl } from "../lib/rating.js?v=20261231008";

const fmt = (n) => Number(n || 0).toLocaleString("ja-JP");
const setText = (ctx, size = 20, bold = false, color = "#172953") => {
  ctx.font = `${bold ? 700 : 500} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
};

function fit(ctx, value, x, y, width, size = 22, bold = false, color = "#172953") {
  setText(ctx, size, bold, color);
  const str = String(value ?? "");
  if (ctx.measureText(str).width <= width) ctx.fillText(str, x, y);
  else {
    let cut = str;
    while (cut.length && ctx.measureText(cut + "…").width > width) cut = cut.slice(0, -1);
    ctx.fillText(cut + "…", x, y);
  }
}

const bitmapCache = new Map();
async function bitmap(url) {
  if (!url) return null;
  if (bitmapCache.has(url)) return bitmapCache.get(url);
  const promise = (async () => {
    const candidates = [];
    candidates.push(url);
    try {
      const absolute = new URL(url, location.href).href;
      candidates.push(`https://wsrv.nl/?url=${encodeURIComponent(absolute)}&output=png`);
    } catch {}
    for (const candidate of candidates) {
      try {
        const resp = await fetch(candidate, { mode: "cors", signal: AbortSignal.timeout(6500) });
        if (resp.ok) return await createImageBitmap(await resp.blob());
      } catch {}
    }
    return null;
  })();
  bitmapCache.set(url, promise);
  return promise;
}

export const HISTORY_IMAGE_PAGE_SIZE = 80;
function drawFittedBanner(ctx, img, x, y, w, h) {
  // Keep the banner at its existing scale, but match the rectangular border
  // to the *painted image bounds*. The nominal 244x76 cell is taller than a
  // normal wide pop'n banner, which previously created large top/bottom gaps.
  let dx = x,
    dy = y,
    dw = w,
    dh = h;
  if (img) {
    const scale = Math.min(w / img.width, h / img.height);
    dw = img.width * scale;
    dh = img.height * scale;
    dx = x + (w - dw) / 2;
    dy = y + (h - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, y, w, h);
    fit(ctx, "NO IMAGE", x + 20, y + h / 2, w - 40, 16, false, "#68789c");
  }
  ctx.strokeStyle = HISTORY_PALETTE.line;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(dx + 0.75, dy + 0.75, dw - 1.5, dh - 1.5);
}

// Share image design follows the existing PSM cards: pale blue surfaces, navy text,
// colored chart labels and compact, readable score/medal/rank changes.
const HISTORY_PALETTE = {
  navy: "#182d61",
  muted: "#61739b",
  line: "#cdd7f2",
  page: "#f3f6ff",
  lavender: "#edf0ff",
  pink: "#ffe9f3",
  green: "#147d53",
};

function pill(ctx, x, y, w, h, fill, stroke = null) {
  roundedRect(ctx, x, y, w, h, h / 2, fill, stroke);
}

function maxTextLines(ctx, value, width, maxLines = 2, fontSize = 21) {
  const txt = String(value || "－");
  setText(ctx, fontSize, true, HISTORY_PALETTE.navy);
  const all = Array.from(txt);
  const result = [];
  let line = "";
  for (const char of all) {
    if (ctx.measureText(line + char).width > width && line) {
      result.push(line);
      line = char;
    } else line += char;
  }
  if (line) result.push(line);
  if (result.length <= maxLines) return result;
  const shown = result.slice(0, maxLines);
  let last = shown[maxLines - 1];
  while (last.length && ctx.measureText(last + "…").width > width) last = last.slice(0, -1);
  shown[maxLines - 1] = last + "…";
  return shown;
}

function scoreDelta(now, old, digits) {
  if (old === null || old === undefined || now === null || now === undefined)
    return { value: "－", color: HISTORY_PALETTE.muted };
  const diff = Number(now) - Number(old);
  const rounded = diff.toFixed(digits);
  return {
    value: `${diff > 0 ? "+" : ""}${rounded}`,
    color: diff > 0 ? HISTORY_PALETTE.green : diff < 0 ? "#bf4761" : HISTORY_PALETTE.muted,
  };
}

function drawMetric(ctx, { x, y, w, label, value, diff, accent, tint }) {
  roundedRect(ctx, x, y, w, 116, 18, "#fff", HISTORY_PALETTE.line);
  pill(ctx, x + 18, y + 14, 8, 29, accent);
  fit(ctx, label, x + 34, y + 28, w - 55, 18, true, HISTORY_PALETTE.muted);
  fit(ctx, value, x + 20, y + 81, w - 185, 40, true, HISTORY_PALETTE.navy);
  if (diff) {
    const val = diff.value;
    setText(ctx, 20, true, diff.color);
    const tw = Math.max(70, ctx.measureText(val).width + 30);
    pill(ctx, x + w - tw - 16, y + 61, tw, 38, tint);
    fit(ctx, val, x + w - tw, y + 81, tw - 20, 20, true, diff.color);
  }
}

// Consistent columns for score, medal and rank: label | before | arrow | after.
// Each value uses the center of its own column (not content-dependent offsets).
const CHANGE_GRID = { labelX: 770, labelW: 112, beforeX: 894, beforeW: 82, arrowX: 986, afterX: 1022, afterW: 100 };

function centerText(ctx, text, x, y, w, fontSize = 18, bold = true, color = HISTORY_PALETTE.navy) {
  setText(ctx, fontSize, bold, color);
  const value = String(text ?? "－");
  let size = fontSize;
  while (size > 13 && ctx.measureText(value).width > w - 6) {
    size--;
    setText(ctx, size, bold, color);
  }
  ctx.textAlign = "center";
  ctx.fillText(value, x + w / 2, y);
  ctx.textAlign = "left";
}

function centerAsset(ctx, img, code, x, y, w, h = 34) {
  if (!img) {
    centerText(ctx, "－", x, y, w, 18, true, HISTORY_PALETTE.muted);
    return;
  }
  const ratio = Math.min((w - 8) / img.width, h / img.height);
  const dw = img.width * ratio,
    dh = img.height * ratio;
  ctx.drawImage(img, x + (w - dw) / 2, y - dh / 2, dw, dh);
}

const rankAsset = (code) => (code && code !== "none" ? rankImageUrl(String(code)) : "");
async function drawCurrentField(ctx, field, y) {
  const g = CHANGE_GRID;
  const label = field.kind === "score" ? "スコア" : field.kind === "medal" ? "メダル" : "ランク";
  const shade = field.kind === "score" ? "#eaf0ff" : field.kind === "medal" ? "#fff0f7" : "#eff1fc";
  // Keep a genuine gap between the three label pills. The extra 2px
  // optical offset centers Japanese text inside each colored background.
  pill(ctx, g.labelX, y - 13, g.labelW, 26, shade);
  centerText(ctx, label, g.labelX, y + 2, g.labelW, 16, true, HISTORY_PALETTE.navy);
  if (field.kind === "score") {
    centerText(ctx, fmt(field.before), g.beforeX, y + 2, g.beforeW, 19, true);
    centerText(ctx, fmt(field.after), g.afterX, y + 2, g.afterW, 19, true);
  } else {
    const item = async (code) => {
      if (field.kind === "medal") {
        const info = medalInfo(code);
        return info?.url ? bitmap(info.url) : null;
      }
      return bitmap(rankAsset(code));
    };
    centerAsset(ctx, await item(field.before), field.before, g.beforeX, y + 2, g.beforeW, 24);
    centerAsset(ctx, await item(field.after), field.after, g.afterX, y + 2, g.afterW, 24);
  }
  centerText(ctx, "→", g.arrowX, y + 2, 24, 18, true, "#8492b6");
}

export async function renderUpdateHistoryImage(history, page = 0) {
  const baseline = !history.previous_saved_at;
  const changes = currentChanges(history);
  const pages = Math.max(1, Math.ceil(changes.length / HISTORY_IMAGE_PAGE_SIZE));
  const pageIndex = Math.min(pages - 1, Math.max(0, page));
  const entries = changes.slice(pageIndex * HISTORY_IMAGE_PAGE_SIZE, (pageIndex + 1) * HISTORY_IMAGE_PAGE_SIZE);
  const W = 1180,
    header = 335,
    rowHeight = 108,
    rowGap = 10;
  const cardArea = entries.length ? entries.length * (rowHeight + rowGap) - rowGap : 138;
  const H = header + cardArea + 75;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const P = HISTORY_PALETTE;
  ctx.fillStyle = P.page;
  ctx.fillRect(0, 0, W, H);
  // Outer poster is a natural extension of the site's white/blue card UI.
  roundedRect(ctx, 17, 17, W - 34, H - 34, 26, "#fff", P.line);
  // Sparse accents use the same chart palette, never unverified data.
  roundedRect(ctx, 32, 32, W - 64, 86, 19, "#f0f3ff");
  fit(ctx, baseline ? "初回保存（基準データ）" : "更新結果", 60, 76, 650, 34, true, P.navy);
  // Recording source belongs in the history list, not on the shared image.
  // The dates are present once at the top, with balanced spacing.
  pill(ctx, 48, 132, 532, 48, "#f6f8ff", "#d9e2f8");
  pill(ctx, 600, 132, 532, 48, "#f6f8ff", "#d9e2f8");
  fit(ctx, `前回保存  ${formatDateTime(history.previous_saved_at)}`, 69, 156, 485, 18, true, P.muted);
  fit(ctx, `今回保存  ${formatDateTime(history.created_at)}`, 620, 156, 485, 18, true, P.muted);
  const classValue =
    history.official_after === null || history.official_after === undefined
      ? "－"
      : Number(history.official_after).toFixed(2);
  const psrValue = Number(history.psr_after || 0).toFixed(2);
  const d1 = baseline
    ? { value: "－", color: P.muted }
    : scoreDelta(history.official_after, history.official_before, 2);
  const d2 = baseline ? { value: "－", color: P.muted } : scoreDelta(history.psr_after, history.psr_before, 2);
  drawMetric(ctx, {
    x: 48,
    y: 198,
    w: 392,
    label: "ポップンクラス",
    value: classValue,
    diff: d1,
    accent: "#8ea3e9",
    tint: "#eaf7ef",
  });
  drawMetric(ctx, {
    x: 454,
    y: 198,
    w: 392,
    label: "PSR",
    value: psrValue,
    diff: d2,
    accent: "#e6a5d4",
    tint: "#eaf7ef",
  });
  drawMetric(ctx, {
    x: 860,
    y: 198,
    w: 272,
    label: "更新譜面数",
    value: String(changes.length),
    diff: null,
    accent: "#f1c657",
    tint: "#f9f5e6",
  });
  if (!entries.length) {
    roundedRect(ctx, 48, header + 2, W - 96, 137, 16, "#f8faff", "#d9e2f6");
    fit(
      ctx,
      baseline ? "現在の登録データを基準として保存しました" : "前回の保存から今作の変更はありません",
      84,
      header + 70,
      980,
      23,
      true,
      P.muted,
    );
  }
  // Load actual song artwork and rank/medal assets before painting. This keeps
  // PNG export deterministic when the same history is opened later.
  await Promise.all(
    entries.flatMap((row) => [
      bitmap(row.banner_url),
      ...(row.fields || [])
        .filter((f) => f.kind === "medal")
        .flatMap((f) => [bitmap(medalInfo(f.before).url), bitmap(medalInfo(f.after).url)]),
      ...(row.fields || [])
        .filter((f) => f.kind === "rank")
        .flatMap((f) => [bitmap(rankAsset(f.before)), bitmap(rankAsset(f.after))]),
    ]),
  );
  for (let i = 0; i < entries.length; i++) {
    const row = entries[i],
      y = header + i * (rowHeight + rowGap);
    roundedRect(ctx, 48, y, W - 96, rowHeight, 17, i % 2 === 0 ? "#ffffff" : "#fbfcff", P.line);
    // A single horizontal song row, matching the site's score/PSR cards.
    // No decorative left-side stripe or separate box around changes.
    // Match the 16px horizontal/vertical card inset, and avoid needless
    // letterboxing by using the original banner's wide aspect ratio.
    drawFittedBanner(ctx, await bitmap(row.banner_url), 64, y + 16, 244, 76);
    const color = CHART_COLORS[row.chart] || "#8995b3";
    // Compact, vertically centered chart/level stack with 6px separation.
    pill(ctx, 334, y + 21, 60, 30, color);
    centerText(ctx, CHART_LABELS[row.chart] || row.chart, 334, y + 38, 60, 18, true, "#15233f");
    pill(ctx, 334, y + 57, 60, 30, "#eef2fb", "#d6def2");
    centerText(ctx, String(row.level || "－"), 334, y + 74, 60, 19, true, P.navy);
    const titleLines = maxTextLines(ctx, row.title || "－", 315, 2, 23);
    // Leave a clearer gap between the genre and title without pushing
    // the text above the card's visual center.
    const genreY = titleLines.length === 1 ? y + 39 : y + 25;
    const titleY = titleLines.length === 1 ? y + 74 : y + 58;
    fit(ctx, row.genre || "－", 415, genreY, 315, 16, false, P.muted);
    for (let j = 0; j < titleLines.length; j++) fit(ctx, titleLines[j], 415, titleY + j * 26, 315, 23, true, P.navy);
    // Columns stay centered vertically for one, two or three updated fields.
    const fields = row.fields || [];
    // Three 26px labels on 30px centers leave a visible 4px gutter.
    const positions =
      fields.length === 1 ? [y + 54] : fields.length === 2 ? [y + 39, y + 69] : [y + 24, y + 54, y + 84];
    for (let j = 0; j < fields.length; j++) await drawCurrentField(ctx, fields[j], positions[j] ?? y + 82);
  }
  setText(ctx, 16, true, "#8190b0");
  ctx.textAlign = "right";
  ctx.fillText("Popn Score Manager", W - 52, H - 36);
  ctx.textAlign = "left";
  if (pages > 1) fit(ctx, `${pageIndex + 1} / ${pages}`, 55, H - 36, 100, 16, true, P.muted);
  return canvas;
}

export async function downloadHistoryImage(canvas, history) {
  downloadBlob(
    await canvasToBlob(canvas),
    `PSM_更新履歴_${new Date(history.created_at).toISOString().replace(/[:.]/g, "-")}${history._page ? `_p${history._page + 1}` : ""}.png`,
  );
}

export async function shareHistoryImage(canvas, history) {
  const blob = await canvasToBlob(canvas),
    result = await shareFile(
      new File([blob], "PSM_更新履歴.png", { type: "image/png" }),
      "Popn Score Manager 更新履歴",
    );
  if (result) return result;
  await downloadHistoryImage(canvas, history);
  return "downloaded";
}
