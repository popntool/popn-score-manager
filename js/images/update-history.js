import { currentChanges } from "../api/update-history.js?v=20261231022";
import {
  CARD_H,
  CARD_W,
  FOOTER_H,
  GAP,
  HEADER_H,
  createCanvas,
  drawFooter,
  drawHeader,
  drawMedal,
  drawSongCard,
  isUnplayed,
  jpegBlob,
  labelledRight,
  preload,
  recordUrls,
  shareBlob,
  text,
  theme,
} from "./common.js?v=20261231022";
import { downloadBlob } from "../lib/files.js?v=20261231022";
import { formatDateTime } from "../lib/format.js?v=20261231022";
import { rankFromScore } from "../lib/rating.js?v=20261231022";

export const HISTORY_IMAGE_PAGE_SIZE = 80;

// The current-version record before and after the save; a field that did not change is not listed.
function records(row) {
  const field = (kind) => (row.fields || []).find((item) => item.kind === kind),
    score = field("score"),
    medal = field("medal");
  const after = {
      score: Number(score ? score.after : row.version_score) || 0,
      code: medal ? medal.after : row.current_medal_code,
    },
    before = { score: Number(score ? score.before : after.score) || 0, code: medal ? medal.before : after.code };
  return { before, after };
}

async function drawChangeCard(ctx, row, x, y) {
  const colors = theme(),
    { before, after } = records(row),
    gain = after.score - before.score,
    rankBefore = before.score > 0 ? rankFromScore(before.score, before.code) : "",
    rankAfter = after.score > 0 ? rankFromScore(after.score, after.code) : "";
  await drawSongCard(ctx, row, after, x, y, {
    sideWidth: rankBefore !== rankAfter ? 104 : 16,
    top: async (left, right, middle) => {
      const labelWidth = text(ctx, "前回", left, middle, { size: 11, weight: 500, color: colors.cardMuted }) + 4;
      if (isUnplayed(before)) text(ctx, "－", left + labelWidth, middle);
      else {
        await drawMedal(ctx, before, left + labelWidth, middle - 9, 18);
        text(ctx, before.score, left + labelWidth + 21, middle, { number: true });
      }
      if (gain)
        text(ctx, `${gain > 0 ? "+" : ""}${gain.toLocaleString("ja-JP")}`, right, middle, {
          size: 17,
          align: "right",
          number: true,
          color: gain > 0 ? colors.gold : colors.cardMuted,
        });
      else if (before.code !== after.code)
        text(ctx, "メダル更新", right, middle, { size: 12, align: "right", color: colors.gold });
    },
    side: (right, top) => {
      if (rankBefore === rankAfter) return;
      labelledRight(ctx, "ランク", `${rankBefore || "－"} → ${rankAfter || "－"}`, right, top + 81);
    },
  });
}

const change = (after, before) => {
  if (after == null || before == null) return "";
  const value = Number(after) - Number(before);
  return Math.abs(value) < 0.005 ? "±0" : `${value > 0 ? "+" : ""}${value.toFixed(2)}`;
};

export async function renderUpdateHistoryImage(history, page = 0) {
  const baseline = !history.previous_saved_at,
    changes = currentChanges(history),
    pages = Math.max(1, Math.ceil(changes.length / HISTORY_IMAGE_PAGE_SIZE)),
    pageIndex = Math.min(pages - 1, Math.max(0, page)),
    entries = changes.slice(pageIndex * HISTORY_IMAGE_PAGE_SIZE, (pageIndex + 1) * HISTORY_IMAGE_PAGE_SIZE);
  await preload(
    entries.flatMap((row) => {
      const { before, after } = records(row);
      return [row.banner_url, ...recordUrls(before), ...recordUrls(after)];
    }),
  );
  const columns = entries.length > 12 ? 3 : 2,
    width = columns * CARD_W + (columns - 1) * GAP,
    listHeight = entries.length ? Math.ceil(entries.length / columns) * (CARD_H + GAP) : 120,
    height = HEADER_H + listHeight + FOOTER_H;
  const [canvas, ctx] = await createCanvas(width, height, 1.5);
  const figure = (label, after, before) => [
    label,
    after == null ? "－" : Number(after).toFixed(2),
    baseline ? "" : change(after, before),
  ];
  drawHeader(ctx, width, {
    title: baseline ? "初回保存" : "更新結果",
    note: baseline
      ? formatDateTime(history.created_at)
      : `${formatDateTime(history.previous_saved_at)} → ${formatDateTime(history.created_at)}`,
    figures: [
      ["更新譜面", String(changes.length)],
      figure("PSR", history.psr_after || 0, history.psr_before),
      figure("ポップンクラス", history.official_after, history.official_before),
    ],
  });
  if (!entries.length)
    text(
      ctx,
      baseline ? "現在の登録データを基準として保存しました" : "前回の保存から今作の変更はありません",
      width / 2,
      HEADER_H + listHeight / 2,
      { size: 17, align: "center", color: theme().muted },
    );
  for (let i = 0; i < entries.length; i++)
    await drawChangeCard(
      ctx,
      entries[i],
      (i % columns) * (CARD_W + GAP),
      HEADER_H + Math.floor(i / columns) * (CARD_H + GAP),
    );
  drawFooter(ctx, width, height, pages > 1 ? `${pageIndex + 1} / ${pages}` : "");
  return canvas;
}

const fileName = (history) =>
  `PSM_更新履歴_${new Date(history.created_at).toISOString().replace(/[:.]/g, "-")}${history._page ? `_p${history._page + 1}` : ""}.jpg`;

export async function downloadHistoryImage(canvas, history) {
  downloadBlob(await jpegBlob(canvas), fileName(history));
}

export async function shareHistoryImage(canvas, history) {
  return shareBlob(await jpegBlob(canvas), fileName(history), "Pop'n Score Manager 更新履歴");
}
