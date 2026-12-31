import {
  INK,
  LINE,
  MUTED,
  PANEL,
  canvas,
  containTrimmedSharp,
  escFile,
  footer,
  header,
  loadImage,
  medalFallback,
  shareBlob,
  text,
} from "./common.js?v=20261231013";
import { canvasToBlob, roundedRect } from "../lib/canvas.js?v=20261231013";
import { medalStats } from "../lib/medals.js?v=20261231013";

// One entry per medal column, each with the count for every level.
function distributionItems(rowsByLevel, levels) {
  const statsByLevel = levels.map((level) => medalStats(rowsByLevel.get(level) || []));
  return medalStats([]).map((item, index) => ({ ...item, counts: statsByLevel.map((stats) => stats[index].count) }));
}

async function drawDistributionIcon(ctx, item, x, y, w, h) {
  if (item.type === "dash") {
    text(ctx, "－", x + w / 2, y + h / 2, 18, 800, MUTED, "center");
    return;
  }
  if (item.type === "no-play") {
    text(ctx, "NO", x + w / 2, y + h / 2 - 7, 8, 800, MUTED, "center");
    text(ctx, "PLAY", x + w / 2, y + h / 2 + 6, 8, 800, MUTED, "center");
    return;
  }
  const img = await loadImage(item.url);
  if (img) {
    containTrimmedSharp(ctx, img, x + 2, y + 2, w - 4, h - 4);
    return;
  }
  medalFallback(ctx, item.label, x + (w - 30) / 2, y + (h - 30) / 2, 30);
}

export async function shareMedalDistributionImage(rows, startLevel, endLevel, username) {
  let start = Number(startLevel),
    end = Number(endLevel);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error("開始レベルと終了レベルを選択してください。");
  if (start > end) [start, end] = [end, start];
  const levels = [];
  for (let level = end; level >= start; level--) levels.push(level);
  const target = rows.filter((row) => Number(row.level) >= start && Number(row.level) <= end);
  if (!target.length) throw new Error(`Lv.${start}〜${end} の譜面がありません。`);
  const rowsByLevel = new Map(levels.map((level) => [level, target.filter((row) => Number(row.level) === level)]));
  const items = distributionItems(rowsByLevel, levels),
    legendUrls = [...new Set(items.filter((item) => item.url).map((item) => item.url))];
  const missing = await Promise.all(legendUrls.map(async (url) => ({ url, image: await loadImage(url) })));
  if (missing.some((item) => !item.image))
    throw new Error("公式メダル画像を読み込めませんでした。通信環境を確認して再度お試しください。");
  const pad = 18,
    leftW = 64,
    colW = 52,
    rowH = 40,
    headerH = 56,
    tableW = leftW + items.length * colW,
    width = Math.max(940, pad * 2 + tableW),
    tableX = Math.round((width - tableW) / 2),
    tableY = 96,
    height = tableY + headerH + levels.length * rowH + 34;
  const [c, ctx] = canvas(width, height);
  header(
    ctx,
    `Lv.${start}〜${end} 歴代メダル分布`,
    `対象 ${target.length.toLocaleString("ja-JP")}譜面`,
    username,
    width,
  );
  roundedRect(ctx, tableX, tableY, tableW, headerH + levels.length * rowH, 10, PANEL, LINE, 2);
  ctx.strokeStyle = "#e6dfc7";
  ctx.lineWidth = 1;
  for (let i = 0; i <= items.length; i++) {
    const x = tableX + leftW + i * colW;
    ctx.beginPath();
    ctx.moveTo(x, tableY);
    ctx.lineTo(x, tableY + headerH + levels.length * rowH);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(tableX + leftW, tableY);
  ctx.lineTo(tableX + leftW, tableY + headerH + levels.length * rowH);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tableX, tableY + headerH);
  ctx.lineTo(tableX + tableW, tableY + headerH);
  ctx.stroke();
  for (let i = 1; i < levels.length; i++) {
    const y = tableY + headerH + i * rowH;
    ctx.beginPath();
    ctx.moveTo(tableX, y);
    ctx.lineTo(tableX + tableW, y);
    ctx.stroke();
  }
  for (let cIndex = 0; cIndex < items.length; cIndex++)
    await drawDistributionIcon(
      ctx,
      items[cIndex],
      tableX + leftW + cIndex * colW + 8,
      tableY + 8,
      colW - 16,
      headerH - 16,
    );
  for (let r = 0; r < levels.length; r++) {
    const level = levels[r],
      rowY = tableY + headerH + r * rowH;
    text(ctx, `Lv.${level}`, tableX + leftW / 2, rowY + rowH / 2, 13, 900, INK, "center");
    items.forEach((item, cIndex) => {
      const count = item.counts[r],
        color = count === 0 ? MUTED : INK;
      text(
        ctx,
        count.toLocaleString("ja-JP"),
        tableX + leftW + cIndex * colW + colW / 2,
        rowY + rowH / 2,
        12,
        800,
        color,
        "center",
      );
    });
  }
  footer(ctx, width, height);
  return shareBlob(
    await canvasToBlob(c),
    `popn_medal_distribution_lv${start}-${end}_${escFile(username)}.png`,
    `pop'n Score Manager Lv.${start}〜${end} 歴代メダル分布`,
  );
}
