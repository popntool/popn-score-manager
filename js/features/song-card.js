import { CHART_LABELS } from "../lib/charts.js?v=20261231028";
import { escapeHtml } from "../lib/dom.js?v=20261231028";
import { COOL_PERFECT, currentMedalCode, isCoolPerfect, medalInfo } from "../lib/medals.js?v=20261231028";
import { rankFromScore, rankImageUrl, rankProgress, songPopClass } from "../lib/rating.js?v=20261231028";

const codeOf = (code) => String(code || "none").toLowerCase();
const historyRecord = (row) => ({ score: Number(row.score) || 0, code: codeOf(row.medal_code) });
export const currentRecord = (row) => ({ score: Number(row.version_score) || 0, code: codeOf(currentMedalCode(row)) });
export const isUnplayed = ({ score, code }) => score <= 0 && code === "none";

export function medalHtml({ score, code }) {
  if (isCoolPerfect(score)) return `<img class="card-medal" src="${COOL_PERFECT.url}" alt="COOL PERFECT">`;
  if (code === "none") return '<span class="card-medal is-empty" aria-label="メダルなし">－</span>';
  const info = medalInfo(code);
  return `<img class="card-medal" src="${escapeHtml(info.url)}" alt="${escapeHtml(info.label)}" loading="lazy">`;
}

export function rankHtml({ score, code }) {
  const rank = rankFromScore(score, code);
  return `<img class="card-rank" src="${rankImageUrl(rank)}" alt="ランク${rank}" loading="lazy">`;
}

// The banner, and the same banner enlarged behind the row under a veil.
export function bannerHtml(row) {
  if (!row.banner_url) return '<div class="card-banner is-empty">NO IMAGE</div>';
  const url = escapeHtml(row.banner_url);
  return `<img class="card-backdrop" src="${url}" alt="" aria-hidden="true" loading="lazy"><img class="card-banner" src="${url}" alt="" loading="lazy">`;
}

// A banner that cannot be loaded gives way to the empty frame, never to the browser's broken picture.
document.addEventListener(
  "error",
  ({ target }) => {
    if (!(target instanceof HTMLImageElement)) return;
    if (target.matches(".card-backdrop")) target.remove();
    else if (target.matches(".card-banner"))
      target.replaceWith(
        Object.assign(document.createElement("div"), { className: "card-banner is-empty", textContent: "NO IMAGE" }),
      );
  },
  true,
);

export const chartTag = (row) =>
  `<span class="chart-tag ${escapeHtml(String(row.chart || "").toLowerCase())}">${CHART_LABELS[row.chart] || escapeHtml(row.chart)} ${Number(row.level) || "－"}</span>`;

export function gaugeHtml(record) {
  if (isUnplayed(record))
    return '<div class="card-gauge"><span class="gauge-line"><b></b><i></i><b></b></span><span class="gauge-note">今作は未プレー</span></div>';
  const { from, to, percent, remaining, needsClear } = rankProgress(record.score, record.code);
  const note = !to
    ? '<strong class="gauge-top">最高ランク</strong>'
    : needsClear
      ? "クリアで到達"
      : `あと <b>${remaining.toLocaleString("ja-JP")}</b>`;
  return `<div class="card-gauge${to ? "" : " is-top"}"><span class="gauge-line"><b>${from}</b><i><span style="width:${percent}%"></span></i><b>${to || ""}</b></span><span class="gauge-note">${note}</span></div>`;
}

// `side` is what stands to the right of the names.
export const cardFoot = (row, side = gaugeHtml(currentRecord(row))) =>
  `<div class="card-foot">${chartTag(row)}<div class="card-names"><span class="card-genre">${escapeHtml(row.genre)}</span><h2 class="card-title">${escapeHtml(row.title)}</h2></div>${side}</div>`;

export function songCard(row) {
  const history = historyRecord(row),
    current = currentRecord(row),
    unplayed = isUnplayed(current),
    isBest = !unplayed && current.score > 0 && current.score === history.score;
  const historyValue = isUnplayed(history)
    ? '<b class="card-history-score">－</b>'
    : `${medalHtml(history)}<b class="card-history-score${isBest ? " is-best" : ""}">${history.score}</b>`;
  const label = `${row.title} ${CHART_LABELS[row.chart] || row.chart} ${row.level} の詳細を開く`;
  return `<article class="score-card">
 ${bannerHtml(row)}
 <div class="card-record"><div class="card-record-top"><span class="card-class">${unplayed ? "" : `ポックラ <b>${songPopClass(row).toFixed(2)}</b>`}</span><span class="card-history">歴代 ${historyValue}</span></div>
 <div class="card-current">${unplayed ? '<span class="card-no-play">NO PLAY</span>' : `${medalHtml(current)}${rankHtml(current)}<strong class="card-score">${current.score}</strong>`}</div></div>
 ${cardFoot(row)}
 <button class="card-open" type="button" data-open-song="${escapeHtml(row.id)}" aria-label="${escapeHtml(label)}"></button>
</article>`;
}

// Heading of the song detail and score editor screens: the same look, with room for the full names.
export const songHero = (row) =>
  `<div class="song-hero">${bannerHtml(row)}<div class="song-hero-names">${chartTag(row)}<div class="card-names"><span class="card-genre">${escapeHtml(row.genre)}</span><strong class="card-title">${escapeHtml(row.title)}</strong></div></div></div>`;

export function songRecords(row) {
  const line = (label, record, className = "") =>
    `<div class="song-record${className}"><span>${label}</span>${isUnplayed(record) ? '<span class="card-no-play">NO PLAY</span>' : `${medalHtml(record)}${rankHtml(record)}<strong>${record.score}</strong>`}</div>`;
  return `<div class="song-records">${line("歴代", historyRecord(row))}${line("今作", currentRecord(row), " is-current")}<div class="song-record-foot"><span class="card-class">ポックラ <b>${songPopClass(row).toFixed(2)}</b></span>${gaugeHtml(currentRecord(row))}</div></div>`;
}

export const icon = (name) => `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#psm-icon-${name}"></use></svg>`;

// A saved record in the shape of a song row. `banner` stands for the save: its best song.
// With `quiet`, a save without updates, it is a low row with that word in place of banner and figures.
export function historyRow({ quiet, banner, topHtml, figureHtml, note, title, openHtml, actionsHtml }) {
  const record = `${bannerHtml({ banner_url: banner })}
 <div class="card-record"><div class="card-record-top">${topHtml}</div><div class="card-current">${figureHtml}</div></div>`;
  return `<article class="score-card history-row${quiet ? " is-quiet" : ""}">
 ${quiet ? "" : record}
 <div class="card-foot"><div class="card-names"><span class="card-genre">${escapeHtml(note)}</span><h2 class="card-title">${escapeHtml(title)}</h2></div>${quiet ? `<span class="history-row-quiet">${quiet}</span>` : ""}</div>
 ${openHtml}<div class="history-row-actions">${actionsHtml}</div>
</article>`;
}
