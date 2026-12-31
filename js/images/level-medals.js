import {
  FOOTER_H,
  GAP,
  HEADER_H,
  PAD,
  createCanvas,
  drawBannerRow,
  drawClearBar,
  drawClearLegend,
  drawFooter,
  drawHeader,
  drawMedal,
  drawMedalIcon,
  escFile,
  isUnplayed,
  jpegBlob,
  preload,
  recordUrls,
  shareBlob,
  text,
  theme,
} from "./common.js?v=20261231029";
import { CHART_COLORS, compareCharts } from "../lib/charts.js?v=20261231029";
import { clearCounts, clearGroups, medalStats } from "../lib/medals.js?v=20261231029";

const COLUMNS = 4,
  LABEL_W = 64,
  TILE_W = 276,
  TILE_H = 58,
  SUMMARY_H = 128,
  GROUP_GAP = 10;

const best = (row) => ({ score: Number(row.score) || 0, code: row.medal_code });
const wikiValue = (row) =>
  row.wiki_difficulty_value == null || !Number.isFinite(Number(row.wiki_difficulty_value))
    ? null
    : Number(row.wiki_difficulty_value);
const wikiLabel = (value) => `${value < 0 ? "-" : "+"}${(Math.round(Math.abs(value) * 10) / 10).toFixed(1)}`;

function wikiGroups(rows) {
  const groups = [];
  for (const row of rows) {
    const label = wikiLabel(wikiValue(row)),
      last = groups.at(-1);
    if (last?.label === label) last.items.push(row);
    else groups.push({ label, items: [row] });
  }
  return groups;
}

// The banner with the chart's colour on its left and the all-time medal on its right.
async function drawTile(ctx, row, x, y) {
  await drawBannerRow(ctx, row, x, y, TILE_W, TILE_H, { x: 10, y: 4, w: 210, h: 50 });
  ctx.fillStyle = CHART_COLORS[row.chart] || theme().line;
  ctx.fillRect(x, y, 5, TILE_H);
  const record = best(row);
  if (isUnplayed(record)) await drawMedalIcon(ctx, { type: "no-play" }, x + 248, y + TILE_H / 2, 36);
  else await drawMedal(ctx, record, x + 230, y + TILE_H / 2 - 18, 36);
}

export async function shareLevelMedalImage(rows, level, username) {
  const target = rows
    .filter((row) => Number(row.level) === Number(level) && wikiValue(row) !== null)
    .sort(
      (a, b) =>
        wikiValue(b) - wikiValue(a) ||
        String(a.title || "").localeCompare(String(b.title || ""), "ja") ||
        compareCharts(a, b),
    );
  if (!target.length) throw new Error(`Lv.${level} にWiki難易度が登録された譜面がありません。`);
  const groups = wikiGroups(target),
    stats = medalStats(target).filter((item) => item.count);
  await preload([
    ...target.flatMap((row) => [row.banner_url, recordUrls(best(row))[0]]),
    ...stats.map((item) => item.url),
  ]);
  const width = LABEL_W + COLUMNS * (TILE_W + GAP) - GAP + PAD,
    groupHeight = ({ items }) => Math.ceil(items.length / COLUMNS) * (TILE_H + GAP) - GAP,
    height = HEADER_H + SUMMARY_H + groups.reduce((sum, group) => sum + groupHeight(group) + GROUP_GAP, 0) + FOOTER_H,
    { played, cleared } = clearCounts(target),
    rate = played ? Math.floor((cleared / played) * 10000) / 100 : 0;
  const [canvas, ctx] = await createCanvas(width, height, 1.5);
  drawHeader(ctx, width, {
    title: `レベル${level} 歴代メダル`,
    note: `${username || "PLAYER"}　Wiki難易度順`,
    figures: [
      ["譜面数", String(target.length)],
      ["クリア率", `${rate.toFixed(2)}%`],
    ],
  });
  const medals = clearGroups(target, true);
  drawClearBar(ctx, medals, PAD, HEADER_H, width - PAD * 2, 12, target.length);
  drawClearLegend(ctx, medals, PAD, HEADER_H + 31);
  const cell = (width - PAD * 2) / Math.max(stats.length, 10);
  for (let i = 0; i < stats.length; i++) {
    const center = PAD + cell * (i + 0.5);
    await drawMedalIcon(ctx, stats[i], center, HEADER_H + 70, 32);
    text(ctx, stats[i].count, center, HEADER_H + 100, { size: 16, align: "center", number: true });
  }
  let y = HEADER_H + SUMMARY_H;
  for (const group of groups) {
    text(ctx, group.label, LABEL_W / 2, y + TILE_H / 2, { size: 20, align: "center", number: true });
    for (let i = 0; i < group.items.length; i++)
      await drawTile(
        ctx,
        group.items[i],
        LABEL_W + (i % COLUMNS) * (TILE_W + GAP),
        y + Math.floor(i / COLUMNS) * (TILE_H + GAP),
      );
    y += groupHeight(group) + GROUP_GAP;
  }
  drawFooter(ctx, width, height);
  return shareBlob(
    await jpegBlob(canvas),
    `popn_level${level}_${escFile(username)}.jpg`,
    `Pop'n Score Manager レベル${level} 歴代メダル`,
  );
}
