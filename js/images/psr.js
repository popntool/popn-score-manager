import {
  INK,
  LINE,
  MUTED,
  PANEL,
  canvas,
  drawBanner,
  drawMedal,
  escFile,
  footer,
  header,
  jpegBlob,
  preload,
  shareBlob,
  text,
} from "./common.js?v=20261231012";
import { roundedRect } from "../lib/canvas.js?v=20261231012";
import { CHART_COLORS, CHART_LABELS } from "../lib/charts.js?v=20261231012";
import { popClassSelection, songPopClass } from "../lib/rating.js?v=20261231012";

function scoreTileLayout(x, y, w, h) {
  // Banner is followed by exactly five horizontally aligned fields:
  // difficulty | level | current medal | current score | song PSR.
  const pad = 5,
    gap = 3,
    chartW = 40,
    levelW = 40,
    medalW = 41,
    scoreW = 69,
    psrW = 58;
  const fixed = chartW + levelW + medalW + scoreW + psrW + gap * 5;
  const bannerW = w - pad * 2 - fixed;
  if (bannerW < 115) throw new Error("PSR画像の列幅が不足しています。");
  let cursor = x + pad;
  const banner = { x: cursor, y: y + pad, w: bannerW, h: h - pad * 2 };
  cursor += bannerW + gap;
  const chart = { x: cursor, y: y + pad, w: chartW, h: h - pad * 2 };
  cursor += chartW + gap;
  const level = { x: cursor, y: y + pad, w: levelW, h: h - pad * 2 };
  cursor += levelW + gap;
  const medal = { x: cursor, y: y + pad, w: medalW, h: h - pad * 2 };
  cursor += medalW + gap;
  const score = { x: cursor, y: y + pad, w: scoreW, h: h - pad * 2 };
  cursor += scoreW + gap;
  const psr = { x: cursor, y: y + pad, w: psrW, h: h - pad * 2 };
  return { banner, chart, level, medal, score, psr };
}

function drawMetricColumn(ctx, label, value, cell) {
  text(ctx, label, cell.x + cell.w / 2, cell.y + Math.round(cell.h * 0.3), 9.7, 800, MUTED, "center");
  text(ctx, value, cell.x + cell.w / 2, cell.y + Math.round(cell.h * 0.73), 12, 900, INK, "center");
}

async function drawScoreTile(ctx, row, x, y, w, h) {
  roundedRect(ctx, x, y, w, h, 8, PANEL, LINE, 2);
  const cell = scoreTileLayout(x, y, w, h);
  await drawBanner(ctx, row, cell.banner.x, cell.banner.y, cell.banner.w, cell.banner.h, false);
  const chartLabel = CHART_LABELS[row.chart] || String(row.chart || "").toUpperCase();
  const chartFill = CHART_COLORS[row.chart] || "#e9eef8";
  // Keep a simple, centered color-backed difficulty label; level is plain text.
  const chartBoxW = Math.min(35, cell.chart.w - 6),
    chartBoxH = 24;
  roundedRect(
    ctx,
    cell.chart.x + (cell.chart.w - chartBoxW) / 2,
    cell.chart.y + (cell.chart.h - chartBoxH) / 2,
    chartBoxW,
    chartBoxH,
    12,
    chartFill,
    null,
    0,
  );
  text(ctx, chartLabel, cell.chart.x + cell.chart.w / 2, cell.chart.y + cell.chart.h / 2, 14, 900, "#141414", "center");
  text(
    ctx,
    String(Number(row.level) || "－"),
    cell.level.x + cell.level.w / 2,
    cell.level.y + cell.level.h / 2,
    16,
    800,
    INK,
    "center",
  );
  const medalSize = Math.min(34, cell.medal.h);
  await drawMedal(
    ctx,
    row,
    cell.medal.x + (cell.medal.w - medalSize) / 2,
    cell.medal.y + (cell.medal.h - medalSize) / 2,
    medalSize,
    true,
  );
  drawMetricColumn(ctx, "スコア", String(Number(row.version_score || 0)), cell.score);
  drawMetricColumn(ctx, "PSR", songPopClass(row).toFixed(2), cell.psr);
}

function columnHeader(ctx, label, count, x, y, w) {
  text(ctx, label, x, y + 13, 16, 900, INK);
  text(ctx, `${count}曲`, x + w, y + 13, 11, 800, MUTED, "right");
  ctx.fillStyle = LINE;
  ctx.fillRect(x, y + 26, w, 2);
}

export async function sharePopClassImage(rows, username, officialPopnClass = null) {
  const { current, other, total } = popClassSelection(rows),
    all = [...current, ...other];
  if (!all.length) throw new Error("PSR対象曲がありません。");
  await preload(all, [], true);
  const width = 1410,
    pad = 18,
    gapX = 9,
    gapY = 5,
    cols = 3,
    rowsPerCol = 20,
    tileW = (width - pad * 2 - gapX * (cols - 1)) / cols,
    tileH = 52,
    gridY = 123;
  const height = gridY + rowsPerCol * (tileH + gapY) + 29;
  const [c, ctx] = canvas(width, height),
    hasOfficial = officialPopnClass !== null && officialPopnClass !== "" && Number.isFinite(Number(officialPopnClass)),
    official = hasOfficial ? Number(officialPopnClass) : null;
  header(
    ctx,
    "Popn Score Rating 対象曲一覧",
    `${hasOfficial ? `ポップンクラス ${official.toFixed(2)}　` : ""}PSR ${total.toFixed(2)}`,
    username,
    width,
  );
  columnHeader(ctx, "今作 TOP 20", current.length, pad, 87, tileW);
  columnHeader(ctx, "その他 TOP 40", other.length, pad + tileW + gapX, 87, tileW * 2 + gapX);
  const columns = [current, other.slice(0, 20), other.slice(20, 40)];
  for (let col = 0; col < cols; col++)
    for (let row = 0; row < columns[col].length; row++)
      await drawScoreTile(
        ctx,
        columns[col][row],
        pad + col * (tileW + gapX),
        gridY + row * (tileH + gapY),
        tileW,
        tileH,
      );
  footer(ctx, width, height);
  return shareBlob(
    await jpegBlob(c),
    `popn_psr_${escFile(username)}.jpg`,
    "pop'n Score Manager Popn Score Rating 対象曲一覧",
  );
}
