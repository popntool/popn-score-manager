import {
  FOOTER_H,
  HEADER_H,
  PAD,
  createCanvas,
  drawClearBar,
  drawClearLegend,
  drawFooter,
  drawHeader,
  drawMedalIcon,
  escFile,
  preload,
  shareBlob,
  text,
  theme,
} from "./common.js?v=20261231015";
import { canvasToBlob } from "../lib/canvas.js?v=20261231015";
import { clearGroups, medalStats } from "../lib/medals.js?v=20261231015";

const LEVEL_W = 72,
  BAR_W = 420,
  TOTAL_W = 76,
  MEDAL_W = 54,
  ROW_H = 38,
  LEGEND_H = 40,
  HEAD_H = 50;

export async function shareMedalDistributionImage(rows, startLevel, endLevel, username) {
  const start = Math.min(Number(startLevel), Number(endLevel)),
    end = Math.max(Number(startLevel), Number(endLevel));
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error("開始レベルと終了レベルを選択してください。");
  const target = rows.filter((row) => Number(row.level) >= start && Number(row.level) <= end);
  if (!target.length) throw new Error(`Lv.${start}〜${end} の譜面がありません。`);
  const levels = [];
  for (let level = end; level >= start; level--) {
    const items = target.filter((row) => Number(row.level) === level);
    levels.push({ level, count: items.length, groups: clearGroups(items, true), stats: medalStats(items) });
  }
  // Medals that nobody holds in this range get no column.
  const columns = medalStats(target)
    .map((item, index) => ({ ...item, index }))
    .filter((item) => item.count);
  await preload(columns.map((item) => item.url));

  const colors = theme(),
    tableX = LEVEL_W + BAR_W + TOTAL_W,
    width = tableX + Math.max(columns.length, 6) * MEDAL_W + PAD,
    top = HEADER_H + LEGEND_H + HEAD_H,
    height = top + levels.length * ROW_H + FOOTER_H,
    range = start === end ? `レベル${start}` : `レベル${start}～${end}`;
  const [canvas, ctx] = await createCanvas(width, height, 1.5);
  drawHeader(ctx, width, {
    title: `${range} 歴代メダル分布`,
    note: username || "PLAYER",
    figures: [["譜面数", target.length.toLocaleString("ja-JP")]],
  });
  drawClearLegend(ctx, clearGroups(target, true), PAD, HEADER_H + LEGEND_H / 2);
  const headY = HEADER_H + LEGEND_H + HEAD_H / 2;
  text(ctx, "譜面数", tableX - 12, headY, { size: 12, weight: 500, align: "right", color: colors.muted });
  for (let i = 0; i < columns.length; i++)
    await drawMedalIcon(ctx, columns[i], tableX + (i + 0.5) * MEDAL_W, headY, 32);
  levels.forEach(({ level, count, groups, stats }, rowIndex) => {
    const y = top + rowIndex * ROW_H,
      middle = y + ROW_H / 2;
    ctx.fillStyle = colors.line;
    ctx.fillRect(0, y, width, 1);
    text(ctx, level, LEVEL_W / 2, middle, { size: 20, align: "center", number: true });
    if (count) drawClearBar(ctx, groups, LEVEL_W, middle - 8, BAR_W, 16, count);
    text(ctx, count, tableX - 12, middle, { size: 16, align: "right", number: true, color: colors.muted });
    columns.forEach((item, i) => {
      const value = stats[item.index].count;
      text(ctx, value, tableX + (i + 0.5) * MEDAL_W, middle, {
        size: 17,
        align: "center",
        number: true,
        color: value ? colors.text : colors.line,
      });
    });
  });
  drawFooter(ctx, width, height);
  return shareBlob(
    await canvasToBlob(canvas),
    `popn_medal_distribution_lv${start}-${end}_${escFile(username)}.png`,
    `Pop'n Score Manager ${range} 歴代メダル分布`,
  );
}
