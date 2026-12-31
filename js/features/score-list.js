import { songCard } from "./song-card.js?v=20261231010";
import { compareCharts } from "../lib/charts.js?v=20261231010";
import { escapeHtml, pagerControls } from "../lib/dom.js?v=20261231010";
import {
  COOL_PERFECT,
  canonicalMedalCode,
  clearCounts,
  clearStatusFromMedal,
  currentMedalCode,
  isCoolPerfect,
  isNoPlay,
  medalOrder,
  medalStats,
} from "../lib/medals.js?v=20261231010";
import { popClassSelection, songPopClass } from "../lib/rating.js?v=20261231010";
import { state } from "../state.js?v=20261231010";

const PAGE_SIZE = 50;
// Much faster than localeCompare() when sorting thousands of rows.
const japaneseOrder = new Intl.Collator("ja");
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
      .map((row) => songCard(row))
      .join("") +
    `<nav class="score-pager"><span>${sorted.length.toLocaleString("ja-JP")}件中 ${(start + 1).toLocaleString("ja-JP")}～${Math.min(start + PAGE_SIZE, sorted.length).toLocaleString("ja-JP")}件</span>${pagerControls(current, pages, "score-page")}</nav>`;
  return current;
}

export function renderPopClass(rows) {
  const { current, other, total } = popClassSelection(rows),
    groups = [
      ["current", "新曲枠", current, 20],
      ["other", "旧曲枠", other, 40],
    ];
  document.querySelector("#totalPopClass").textContent = total.toFixed(2);
  document.querySelector("#popclassContent").innerHTML =
    `<div class="psr-tabs" role="tablist" aria-label="対象曲の枠">${groups.map(([key, title, items, limit]) => `<button type="button" role="tab" id="psrTab-${key}" aria-controls="psrGroup-${key}" data-psr-group="${key}">${title}<span>${items.length}/${limit}曲</span></button>`).join("")}</div>` +
    groups
      .map(
        ([key, , items]) =>
          `<div class="score-list" role="tabpanel" id="psrGroup-${key}" aria-labelledby="psrTab-${key}">${items.length ? items.map((item) => songCard(item)).join("") : '<div class="empty">対象曲がありません。</div>'}</div>`,
      )
      .join("");
  showPsrGroup(state.psrGroup);
  return total;
}

function showPsrGroup(group) {
  state.psrGroup = group;
  for (const tab of document.querySelectorAll("[data-psr-group]")) {
    const selected = tab.dataset.psrGroup === group;
    tab.setAttribute("aria-selected", String(selected));
    document.querySelector(`#psrGroup-${tab.dataset.psrGroup}`).hidden = !selected;
  }
}

export function initPsrTabs() {
  document.querySelector("#popclassContent").addEventListener("click", (event) => {
    const group = event.target.closest("[data-psr-group]")?.dataset.psrGroup;
    if (!group || group === state.psrGroup) return;
    showPsrGroup(group);
    window.scrollTo(0, 0);
  });
}

// The five groups of the folded medal bar.
// Groups with no charts are left out of the bar.
const CLEAR_GROUPS = [
  ["cool-perfect", "COOL", ["cool_perfect"]],
  ["perfect", "PERFECT", ["perfect"]],
  ["full-combo", "FC", ["full_combo"]],
  ["clear", "CLEAR", ["clear"]],
  ["easy", "EASY", ["easy", "long_off"]],
  ["failed", "FAILED", ["failed"]],
];

function renderMedalBar(rows) {
  const counts = {};
  for (const row of rows) {
    if (isNoPlay(row)) continue;
    const code = canonicalMedalCode(row.medal_code);
    if (code === "none" && !isCoolPerfect(row.score)) continue;
    const status = isCoolPerfect(row.score) ? "cool_perfect" : clearStatusFromMedal(code);
    counts[status] = (counts[status] || 0) + 1;
  }
  const groups = CLEAR_GROUPS.map(([key, label, statuses]) => ({
    key,
    label,
    count: statuses.reduce((sum, status) => sum + (counts[status] || 0), 0),
  })).filter(({ count }) => count);
  document.querySelector("#medalBarButton").innerHTML =
    `<span class="medal-bar-line">${groups.map(({ key, count }) => `<i class="${key}" style="flex-grow:${count}"></i>`).join("")}</span><span class="medal-bar-counts${groups.length < 5 ? " is-few" : ""}">${groups.map(({ key, label, count }) => `<span class="${key}">${label} <b>${count.toLocaleString("ja-JP")}</b></span>`).join("") || "メダルの記録はありません"}</span>`;
}

export function renderStats(rows) {
  renderMedalBar(rows);
  const { played, cleared } = clearCounts(rows),
    rate = `${((cleared / Math.max(1, played)) * 100).toFixed(2)}%`,
    medals = medalStats(rows)
      .map((item) => {
        const count = `<strong>${item.count.toLocaleString("ja-JP")}</strong>`;
        if (item.type === "cool")
          return `<div class="medal-stat cool-perfect-stat" title="${item.label}"><img src="${COOL_PERFECT.url}" alt="COOL PERFECT">${count}</div>`;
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

export function initMedalBar() {
  const button = document.querySelector("#medalBarButton"),
    detail = document.querySelector("#medalDetail");
  button.addEventListener("click", () => {
    detail.hidden = !detail.hidden;
    button.setAttribute("aria-expanded", String(!detail.hidden));
  });
}
