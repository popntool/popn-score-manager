import {
  INK,
  LINE,
  MUTED,
  PANEL,
  canvas,
  containTrimmedSharp,
  drawBanner,
  drawMedal,
  escFile,
  footer,
  header,
  jpegBlob,
  loadImage,
  preload,
  shareBlob,
  text,
} from "./common.js?v=20261231008";
import { roundedRect } from "../lib/canvas.js?v=20261231008";
import { compareCharts } from "../lib/charts.js?v=20261231008";
import { clearCounts, medalStats } from "../lib/medals.js?v=20261231008";

async function drawMedalSummary(ctx, rows, x, y, w, h) {
  const items = medalStats(rows),
    cellW = w / items.length;
  roundedRect(ctx, x, y, w, h, 8, PANEL, LINE, 2);
  for (let i = 1; i < items.length; i++) {
    ctx.strokeStyle = "#e6dfc7";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + i * cellW, y);
    ctx.lineTo(x + i * cellW, y + h);
    ctx.stroke();
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i],
      center = x + i * cellW + cellW / 2;
    if (item.type === "dash") text(ctx, "－", center, y + 19, 18, 800, MUTED, "center");
    else if (item.type === "no-play") {
      text(ctx, "NO", center, y + 14, 8, 800, MUTED, "center");
      text(ctx, "PLAY", center, y + 24, 8, 800, MUTED, "center");
    } else {
      const img = await loadImage(item.url);
      if (img) containTrimmedSharp(ctx, img, center - 16, y + 5, 32, 32);
    }
    text(ctx, item.count.toLocaleString("ja-JP"), center, y + h - 12, 12, 900, INK, "center");
  }
}

async function drawLevelTile(ctx, row, x, y, w, h) {
  roundedRect(ctx, x, y, w, h, 7, PANEL, LINE, 2);
  const medalSize = Math.min(34, h - 10),
    medalArea = 52;
  await drawBanner(ctx, row, x + 5, y + 5, w - medalArea - 10, h - 10);
  await drawMedal(ctx, row, x + w - medalArea + (medalArea - medalSize) / 2 - 2, y + (h - medalSize) / 2, medalSize);
}

function wikiDifficultyValue(row) {
  const value = Number(row?.wiki_difficulty_value);
  return Number.isFinite(value) ? value : null;
}

function wikiDifficultyBand(value) {
  const sign = value < 0 ? "-" : "+",
    rounded = Math.round(Math.abs(value) * 10) / 10;
  return `${sign}${rounded.toFixed(1)}`;
}

function wikiDifficultyGroups(rows) {
  const groups = [];
  for (const row of rows) {
    const label = wikiDifficultyBand(wikiDifficultyValue(row)),
      last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(row);
    else groups.push({ label, items: [row] });
  }
  return groups;
}

function drawWikiDifficultyBand(ctx, label, x, y, w, h) {
  roundedRect(ctx, x, y, w, h, 8, "#f4f6fb", LINE, 2);
  text(ctx, label, x + w / 2, y + h / 2, 15, 900, INK, "center");
}

export async function shareLevelMedalImage(rows, level, username) {
  const target = rows
    .filter((row) => Number(row.level) === Number(level) && wikiDifficultyValue(row) !== null)
    .sort(
      (a, b) =>
        wikiDifficultyValue(b) - wikiDifficultyValue(a) ||
        String(a.title || "").localeCompare(String(b.title || ""), "ja") ||
        compareCharts(a, b),
    );
  if (!target.length) throw new Error(`Lv.${level} にWiki難易度が登録された譜面がありません。`);
  const groups = wikiDifficultyGroups(target),
    stats = medalStats(target),
    legendUrls = stats.filter((item) => item.url).map((item) => item.url);
  await preload(target, legendUrls);
  const width = 900,
    pad = 18,
    gap = 6,
    cols = 4,
    labelW = 58,
    labelGap = 7,
    contentW = width - pad * 2 - labelW - labelGap,
    tileW = (contentW - gap * (cols - 1)) / cols,
    tileH = 50,
    groupGap = 7;
  const { played, cleared } = clearCounts(target),
    rate = played ? Math.floor((cleared / played) * 10000) / 100 : 0;
  const summaryY = 91,
    summaryH = 64,
    gridY = 163,
    groupsHeight =
      groups.reduce((sum, group) => sum + Math.ceil(group.items.length / cols) * (tileH + gap) - gap + groupGap, 0) -
      groupGap,
    height = gridY + groupsHeight + 31;
  const [c, ctx] = canvas(width, height);
  header(ctx, `Lv.${level} メダル一覧`, `Wiki難易度順　クリア率 ${rate.toFixed(2)}%`, username, width);
  await drawMedalSummary(ctx, target, pad, summaryY, width - pad * 2, summaryH);
  let y = gridY;
  for (const group of groups) {
    const groupRows = Math.ceil(group.items.length / cols),
      groupH = groupRows * (tileH + gap) - gap;
    drawWikiDifficultyBand(ctx, group.label, pad, y, labelW, groupH);
    for (let i = 0; i < group.items.length; i++) {
      const col = i % cols,
        row = Math.floor(i / cols);
      await drawLevelTile(
        ctx,
        group.items[i],
        pad + labelW + labelGap + col * (tileW + gap),
        y + row * (tileH + gap),
        tileW,
        tileH,
      );
    }
    y += groupH + groupGap;
  }
  footer(ctx, width, height);
  return shareBlob(
    await jpegBlob(c),
    `popn_level${level}_${escFile(username)}.jpg`,
    `pop'n Score Manager Lv.${level} メダル一覧`,
  );
}
