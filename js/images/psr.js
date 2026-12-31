import {
  CARD_H,
  CARD_W,
  FOOTER_H,
  GAP,
  HEADER_H,
  PAD,
  createCanvas,
  drawFooter,
  drawHeader,
  drawMedal,
  drawSongCard,
  escFile,
  isUnplayed,
  jpegBlob,
  labelledRight,
  preload,
  recordUrls,
  shareBlob,
  text,
  theme,
} from "./common.js?v=20261231015";
import { currentMedalCode } from "../lib/medals.js?v=20261231015";
import { popClassSelection, songPopClass } from "../lib/rating.js?v=20261231015";

const COLUMNS = 4,
  TITLE_H = 40;
const current = (row) => ({ score: Number(row.version_score) || 0, code: currentMedalCode(row) });
const best = (row) => ({ score: Number(row.score) || 0, code: row.medal_code });

async function drawTargetCard(ctx, row, position, x, y) {
  const colors = theme(),
    record = current(row),
    history = best(row);
  await drawSongCard(ctx, row, record, x, y, {
    sideWidth: 92,
    top: async (left, right, middle) => {
      const width = text(ctx, position, left, middle, { number: true });
      text(ctx, "位", left + width + 1, middle, { size: 11, weight: 500, color: colors.cardMuted });
      if (isUnplayed(history)) return;
      const color = history.score === record.score ? colors.gold : colors.text,
        scoreWidth = text(ctx, history.score, right, middle, { align: "right", number: true, color });
      await drawMedal(ctx, history, right - scoreWidth - 21, middle - 9, 18);
      text(ctx, "歴代", right - scoreWidth - 24, middle, {
        size: 11,
        weight: 500,
        align: "right",
        color: colors.cardMuted,
      });
    },
    side: (right, top) => labelledRight(ctx, "PSR", songPopClass(row).toFixed(2), right, top + 81, { size: 20 }),
  });
}

export async function sharePopClassImage(rows, username, officialPopnClass = null) {
  const selection = popClassSelection(rows),
    groups = [
      ["新曲枠", selection.current, 20],
      ["旧曲枠", selection.other, 40],
    ].filter(([, items]) => items.length),
    all = groups.flatMap(([, items]) => items);
  if (!all.length) throw new Error("PSR対象曲がありません。");
  await preload(all.flatMap((row) => [row.banner_url, ...recordUrls(current(row)), ...recordUrls(best(row))]));
  const width = COLUMNS * CARD_W + (COLUMNS - 1) * GAP,
    gridHeight = (items) => Math.ceil(items.length / COLUMNS) * (CARD_H + GAP),
    height = HEADER_H + groups.reduce((sum, [, items]) => sum + TITLE_H + gridHeight(items), 0) + FOOTER_H,
    hasOfficial = officialPopnClass !== null && officialPopnClass !== "" && Number.isFinite(Number(officialPopnClass));
  const [canvas, ctx] = await createCanvas(width, height);
  drawHeader(ctx, width, {
    title: "Popn Score Rating 対象曲",
    note: username || "PLAYER",
    figures: [
      ["PSR", selection.total.toFixed(2)],
      ...(hasOfficial ? [["ポップンクラス", Number(officialPopnClass).toFixed(2)]] : []),
    ],
  });
  let y = HEADER_H;
  for (const [title, items, limit] of groups) {
    const titleWidth = text(ctx, title, PAD, y + TITLE_H / 2, { size: 17 });
    text(ctx, `${items.length}/${limit}曲`, PAD + titleWidth + 10, y + TITLE_H / 2, {
      size: 15,
      number: true,
      color: theme().muted,
    });
    y += TITLE_H;
    for (let i = 0; i < items.length; i++)
      await drawTargetCard(
        ctx,
        items[i],
        i + 1,
        (i % COLUMNS) * (CARD_W + GAP),
        y + Math.floor(i / COLUMNS) * (CARD_H + GAP),
      );
    y += gridHeight(items);
  }
  drawFooter(ctx, width, height);
  return shareBlob(
    await jpegBlob(canvas),
    `popn_psr_${escFile(username)}.jpg`,
    "Pop'n Score Manager Popn Score Rating 対象曲",
  );
}
