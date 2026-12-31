import { compareCharts } from "../lib/charts.js?v=20261231005";
import { escapeHtml, pagerControls } from "../lib/dom.js?v=20261231005";
import {
  COOL_PERFECT,
  clearCounts,
  currentMedalCode,
  isCoolPerfect,
  medalInfo,
  medalOrder,
  medalStats,
} from "../lib/medals.js?v=20261231005";
import { popClassSelection, rankFromScore, rankImageUrl, songPopClass } from "../lib/rating.js?v=20261231005";

const PAGE_SIZE = 50;
// Much faster than localeCompare() when sorting thousands of rows.
const japaneseOrder = new Intl.Collator("ja");
function coolPerfectMedalHtml(extraClass = "") {
  return `<img class="cool-perfect-medal${extraClass ? ` ${extraClass}` : ""}" src="${COOL_PERFECT.url}" alt="COOL PERFECT" title="COOL PERFECT">`;
}

const CARD_CHART_LABELS = { LIGHT: "LT", NORMAL: "NM", HYPER: "HP", EX: "EX" };
function scoreCard(row) {
  const historyMedal = medalInfo(row.medal_code),
    nowCode = currentMedalCode(row),
    nowMedal = medalInfo(nowCode);
  const historyScore = Number(row.score) || 0,
    currentScore = Number(row.version_score) || 0;
  const medalImage = (code, info, score) =>
    isCoolPerfect(score)
      ? coolPerfectMedalHtml("card-cool-perfect")
      : String(code || "none").toLowerCase() === "none"
        ? '<span class="no-medal-mark">－</span>'
        : info.url
          ? `<img src="${escapeHtml(info.url)}" alt="${escapeHtml(info.label)}" loading="lazy">`
          : `<span>${escapeHtml(info.label)}</span>`;
  const rankImage = (score, code, label) => {
    const rank = rankFromScore(score, code);
    return `<img src="${rankImageUrl(rank)}" alt="${label} ${escapeHtml(rank)}" loading="lazy">`;
  };
  const record = (label, code, info, score) => {
    const noPlay = score <= 0 && String(code || "none").toLowerCase() === "none";
    if (noPlay)
      return `<div class="score-record is-no-play"><span class="score-record-label">${label}</span><strong class="score-record-unplayed">NO PLAY</strong></div>`;
    return `<div class="score-record"><span class="score-record-label">${label}</span><span class="score-record-medal">${medalImage(code, info, score)}</span><span class="score-record-rank">${rankImage(score, code, label + "ランク")}</span><strong class="score-record-score">${String(score)}</strong></div>`;
  };
  return `<article class="score-card-v300 score-card-v312">
 <div class="score-card-upper">${row.banner_url ? `<img class="song-banner" src="${escapeHtml(row.banner_url)}" alt="" loading="lazy">` : '<div class="song-banner banner-empty">NO IMAGE</div>'}
 <div class="score-records">${record("歴代", row.medal_code, historyMedal, historyScore)}${record("今作", nowCode, nowMedal, currentScore)}</div></div>
 <div class="score-card-lower"><span class="card-chart ${String(row.chart || "").toLowerCase()}">${CARD_CHART_LABELS[row.chart] || escapeHtml(row.chart)}</span><span class="card-genre">${escapeHtml(row.genre)}</span><span class="card-psr-label">PSR</span><button class="score-edit" type="button" data-edit-score="${escapeHtml(row.id)}" aria-label="スコアを編集" title="スコアを編集"></button><strong class="card-level">${Number(row.level) || "－"}</strong><h2 class="card-title">${escapeHtml(row.title)}</h2><strong class="card-popclass">${songPopClass(row).toFixed(2)}</strong></div>
 </article>`;
}

// Default direction of each sort field. The key order is also the tie-break priority.
export const DEFAULT_SCORE_SORT_ORDER = {
  medal: "asc",
  version_score: "desc",
  pop_class: "desc",
  level: "desc",
  score: "desc",
  current_medal: "asc",
  title: "asc",
  version: "desc",
  wiki_difficulty: "desc",
};

export function renderScores(rows, page = 1) {
  const list = document.querySelector("#scoreList");
  if (!rows.length) {
    list.innerHTML = '<div class="empty">条件に合う曲がありません。</div>';
    return 1;
  }
  const field = document.querySelector("#scoreSortField")?.value || "medal",
    direction = document.querySelector("#scoreSortOrder")?.value === "desc" ? -1 : 1,
    wikiValue = (row) => {
      const n = Number(row?.wiki_difficulty_value);
      return Number.isFinite(n) ? n : null;
    },
    numericValue = (row, key) =>
      key === "medal"
        ? isCoolPerfect(row.score)
          ? -1
          : medalOrder(row.medal_code)
        : key === "current_medal"
          ? isCoolPerfect(row.version_score)
            ? -1
            : medalOrder(currentMedalCode(row))
          : key === "pop_class"
            ? songPopClass(row)
            : key === "version"
              ? Number(row.version_order ?? 9999)
              : key === "wiki_difficulty"
                ? wikiValue(row)
                : Number(row[key] || 0),
    compareField = (a, b, key, dir = DEFAULT_SCORE_SORT_ORDER[key] === "desc" ? -1 : 1) => {
      if (key === "title") return japaneseOrder.compare(String(a.title || ""), String(b.title || "")) * dir;
      const av = numericValue(a, key),
        bv = numericValue(b, key);
      if (key === "wiki_difficulty") {
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
      }
      return (av - bv) * dir;
    },
    compare = (a, b) => {
      let result;
      if (field === "wiki_difficulty") {
        result = compareField(a, b, "level", -1);
        if (result) return result;
        result = compareField(a, b, "wiki_difficulty", direction);
        if (result) return result;
      } else {
        result = compareField(a, b, field, direction);
        if (result) return result;
      }
      for (const key of Object.keys(DEFAULT_SCORE_SORT_ORDER)) {
        if (key === field || (field === "wiki_difficulty" && key === "level")) continue;
        result = compareField(a, b, key);
        if (result) return result;
      }
      return compareCharts(a, b);
    },
    sorted = [...rows].sort(compare),
    pages = Math.ceil(sorted.length / PAGE_SIZE),
    current = Math.min(Math.max(1, Number(page) || 1), pages),
    start = (current - 1) * PAGE_SIZE;
  list.innerHTML =
    sorted
      .slice(start, start + PAGE_SIZE)
      .map((row) => scoreCard(row))
      .join("") +
    `<nav class="score-pager"><span>${sorted.length.toLocaleString("ja-JP")}件中 ${(start + 1).toLocaleString("ja-JP")}～${Math.min(start + PAGE_SIZE, sorted.length).toLocaleString("ja-JP")}件</span>${pagerControls(current, pages, "score-page")}</nav>`;
  return current;
}

export function renderPopClass(rows) {
  const { current, other, total } = popClassSelection(rows),
    section = (title, items, limit) =>
      `<section class="popclass-group"><div class="popclass-group-title"><h2>${title}</h2><span>${items.length}/${limit}曲</span></div><div class="score-list">${items.length ? items.map((item) => scoreCard(item)).join("") : '<div class="empty">対象曲がありません。</div>'}</div></section>`;
  document.querySelector("#totalPopClass").textContent = total.toFixed(2);
  document.querySelector("#popclassContent").innerHTML = section("新曲枠", current, 20) + section("旧曲枠", other, 40);
  return total;
}

export function renderStats(rows) {
  const { played, cleared } = clearCounts(rows),
    rate = `${((cleared / Math.max(1, played)) * 100).toFixed(2)}%`,
    medals = medalStats(rows)
      .map((item) => {
        const count = `<strong>${item.count.toLocaleString("ja-JP")}</strong>`;
        if (item.type === "cool")
          return `<div class="medal-stat cool-perfect-stat" title="${item.label}">${coolPerfectMedalHtml()}${count}</div>`;
        if (item.type === "image")
          return `<div class="medal-stat" title="${escapeHtml(item.label)}"><img src="${item.url}" alt="${escapeHtml(item.label)}">${count}</div>`;
        if (item.type === "dash")
          return `<div class="medal-stat unplayed-stat" title="メダルなし"><span aria-label="メダルなし">－</span>${count}</div>`;
        return `<div class="medal-stat no-play-stat"><span class="no-play-label">NO<br>PLAY</span>${count}</div>`;
      })
      .join("");
  document.querySelector("#medalSummary").innerHTML = medals;
  document.querySelector("#clearRateSummary").innerHTML = `<small>クリア率</small><strong>${rate}</strong>`;
}
