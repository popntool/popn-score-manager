import { setSearchOpen } from "./header-search.js?v=20261231027";
import { DEFAULT_SCORE_SORT_ORDER, renderPopClass, renderScores, renderStats } from "./score-list.js?v=20261231027";
import { storedSyncRow } from "./sync-results.js?v=20261231027";
import { $, debounce, escapeHtml } from "../lib/dom.js?v=20261231027";
import { canonicalMedalCode, currentMedalCode, isCoolPerfect } from "../lib/medals.js?v=20261231027";
import { rankFromScore } from "../lib/rating.js?v=20261231027";
import { createMatcher, songSearchText } from "../lib/search-text.js?v=20261231027";
import { updateSortDirectionLabels } from "../lib/sort-labels.js?v=20261231027";
import { state } from "../state.js?v=20261231027";

export function populateVersionFilter() {
  const select = $("#versionFilter"),
    current = select.value,
    versions = [
      ...new Map(state.scores.map((x) => [x.version_name, { name: x.version_name, order: x.version_order }])).values(),
    ].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "ja"));
  select.innerHTML =
    '<option value="ALL">全カテゴリ</option>' +
    versions.map((x) => `<option value="${escapeHtml(x.name)}">${escapeHtml(x.name)}</option>`).join("");
  select.value = [...select.options].some((x) => x.value === current) ? current : "ALL";
}

export const refreshScoreSortLabels = () => updateSortDirectionLabels($("#scoreSortField"), $("#scoreSortOrder"));

let popClassRows = null;
export function applyFilters(reset = false) {
  if (reset) state.scorePage = 1;
  const filtered = state.scores.filter(scoreFilterFromControls());
  $("#scoreResultCount").textContent = `${filtered.length.toLocaleString("ja-JP")}件`;
  $("#scoreStartGuide").hidden = !state.scores.length || state.scores.some(storedSyncRow);
  state.scorePage = renderScores(filtered, state.scorePage);
  renderStats(filtered);
  // The target list ignores the conditions, so draw it only when the scores were reloaded.
  if (popClassRows !== state.scores) {
    popClassRows = state.scores;
    renderPopClass(state.scores);
  }
  updateScoreFilterSummary();
}

function scoreFieldText(selector) {
  return $(selector)?.selectedOptions?.[0]?.textContent?.trim() || "";
}

function shortenScoreSummary(text, max = 18) {
  const value = String(text || "").trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function getPreferredLevelFilterValue() {
  return $("#defaultLevelFilter")?.value || localStorage.getItem("popn-default-level") || "ALL";
}

const PANEL_FILTERS = ["#versionFilter", "#medalFilter", "#rankFilter", "#currentMedalFilter", "#currentRankFilter"];
const countActiveScoreFilters = () => PANEL_FILTERS.filter((selector) => $(selector).value !== "ALL").length;
function appendScoreChip(container, label, { clear = "" } = {}) {
  const chip = document.createElement(clear ? "button" : "span");
  chip.className = `score-active-chip${clear ? " is-removable" : ""}`;
  chip.textContent = label;
  if (clear) {
    chip.type = "button";
    chip.dataset.clearFilter = clear;
    chip.setAttribute("aria-label", `${label} の条件を外す`);
    const mark = document.createElement("b");
    mark.textContent = "×";
    mark.setAttribute("aria-hidden", "true");
    chip.append(mark);
  }
  container.append(chip);
}

// Each condition chip clears only itself; medal/rank inputs are driven by their own pickers.
function clearScoreFilter(name) {
  const picker = {
    medal: ["#filterMedalPicker", "medal"],
    rank: ["#filterRankPicker", "rank"],
    currentMedal: ["#filterCurrentMedalPicker", "medal"],
    currentRank: ["#filterCurrentRankPicker", "rank"],
  }[name];
  if (picker) {
    $(`${picker[0]} [data-filter-${picker[1]}="ALL"]`)?.click();
    return;
  }
  if (name === "search") $("#searchInput").value = "";
  else if (name === "level") $("#levelFilter").value = "ALL";
  else if (name === "version") $("#versionFilter").value = "ALL";
  applyFilters(true);
}

function updateScoreFilterSummary() {
  const chips = $("#scoreActiveFilterChips"),
    countEl = $("#scoreFilterActiveCount");
  if (!chips || !countEl) return;
  chips.innerHTML = "";
  $("#scoreSortToggle .score-quick-toggle-label").textContent = `${scoreFieldText("#scoreSortField")}の${scoreFieldText("#scoreSortOrder")}`;
  const activeCount = countActiveScoreFilters();
  countEl.textContent = String(activeCount);
  countEl.hidden = !activeCount;
  const searchValue = $("#searchInput")?.value?.trim() || "";
  if (searchValue) setSearchOpen(true);
  if (searchValue) appendScoreChip(chips, `検索：${shortenScoreSummary(searchValue, 16)}`, { clear: "search" });
  const levelValue = $("#levelFilter")?.value || "ALL";
  if (levelValue !== "ALL") appendScoreChip(chips, `Lv.${levelValue}`, { clear: "level" });
  const versionValue = $("#versionFilter")?.value || "ALL";
  if (versionValue !== "ALL") appendScoreChip(chips, shortenScoreSummary(versionValue, 18), { clear: "version" });
  const historyMedalValue = $("#medalFilter")?.value || "ALL",
    historyMedalLabel = $("#filterMedalButton")?.getAttribute("aria-label")?.split("：").pop()?.trim() || "全メダル";
  if (historyMedalValue !== "ALL") appendScoreChip(chips, `歴代メダル：${historyMedalLabel}`, { clear: "medal" });
  const historyRankValue = $("#rankFilter")?.value || "ALL";
  if (historyRankValue !== "ALL")
    appendScoreChip(chips, `歴代ランク：${historyRankValue === "UNPLAYED" ? "NO PLAY" : historyRankValue}`, {
      clear: "rank",
    });
  const currentMedalValue = $("#currentMedalFilter")?.value || "ALL",
    currentMedalLabel =
      $("#filterCurrentMedalButton")?.getAttribute("aria-label")?.split("：").pop()?.trim() || "全メダル";
  if (currentMedalValue !== "ALL")
    appendScoreChip(chips, `今作メダル：${currentMedalLabel}`, { clear: "currentMedal" });
  const currentRankValue = $("#currentRankFilter")?.value || "ALL";
  if (currentRankValue !== "ALL")
    appendScoreChip(chips, `今作ランク：${currentRankValue === "UNPLAYED" ? "NO PLAY" : currentRankValue}`, {
      clear: "currentRank",
    });
  chips.parentElement.hidden = !chips.children.length;
}

function setScoreDetailPanelState(which, open) {
  const filterButton = $("#scoreFilterToggle"),
    sortButton = $("#scoreSortToggle"),
    filterPanel = $("#scoreFilterPanel"),
    sortPanel = $("#scoreSortPanel");
  if (which === "filter") {
    filterPanel.hidden = !open;
    filterButton.setAttribute("aria-expanded", String(open));
    filterButton.classList.toggle("is-open", open);
    if (open) {
      sortPanel.hidden = true;
      sortButton.setAttribute("aria-expanded", "false");
      sortButton.classList.remove("is-open");
    }
  } else {
    sortPanel.hidden = !open;
    sortButton.setAttribute("aria-expanded", String(open));
    sortButton.classList.toggle("is-open", open);
    if (open) {
      filterPanel.hidden = true;
      filterButton.setAttribute("aria-expanded", "false");
      filterButton.classList.remove("is-open");
    }
  }
}

function closeScoreDetailPanels() {
  setScoreDetailPanelState("filter", false);
  setScoreDetailPanelState("sort", false);
}

function toggleScoreDetailPanel(which) {
  const panel = $(which === "filter" ? "#scoreFilterPanel" : "#scoreSortPanel");
  setScoreDetailPanelState(which, panel.hidden);
}

function resetScoreFilters() {
  const preferredLevel = getPreferredLevelFilterValue();
  $("#searchInput").value = "";
  $("#levelFilter").value = [...$("#levelFilter").options].some((option) => option.value === preferredLevel)
    ? preferredLevel
    : "ALL";
  $("#versionFilter").value = "ALL";
  $('#filterMedalPicker [data-filter-medal="ALL"]')?.click();
  $('#filterCurrentMedalPicker [data-filter-medal="ALL"]')?.click();
  $('#filterRankPicker [data-filter-rank="ALL"]')?.click();
  $('#filterCurrentRankPicker [data-filter-rank="ALL"]')?.click();
}

function resetScoreSort() {
  const field = $("#scoreSortField");
  field.value = "medal";
  refreshScoreSortLabels();
  $("#scoreSortOrder").value = DEFAULT_SCORE_SORT_ORDER[field.value] || "asc";
}

function populateLevels() {
  const selects = [$("#levelFilter"), $("#defaultLevelFilter"), $("#adminLevelFilter")];
  for (let level = 50; level >= 1; level--) {
    for (const select of selects) {
      const option = document.createElement("option");
      option.value = String(level);
      option.textContent = `Lv.${level}`;
      select.append(option);
    }
  }
  const saved = localStorage.getItem("popn-default-level") || "ALL";
  for (const select of selects.slice(0, 2))
    select.value = [...select.options].some((x) => x.value === saved) ? saved : "ALL";
  updateScoreFilterSummary();
}

// Reads the filter controls once and returns the predicate used by the score list.
function scoreFilterFromControls() {
  const value = (selector) => $(selector)?.value || "ALL",
    matchesSearch = createMatcher($("#searchInput").value),
    level = value("#levelFilter"),
    version = value("#versionFilter"),
    historyMedal = value("#medalFilter"),
    historyRank = value("#rankFilter"),
    currentMedal = value("#currentMedalFilter"),
    currentRank = value("#currentRankFilter"),
    matchesMedal = (selected, code, score) =>
      selected === "ALL" ||
      (selected === "cool_perfect" ? isCoolPerfect(score) : canonicalMedalCode(code) === selected),
    matchesRank = (selected, code, score) => {
      if (selected === "ALL") return true;
      const unplayed = Number(score) <= 0 && canonicalMedalCode(code) === "none";
      return (unplayed ? "UNPLAYED" : rankFromScore(score, code)) === selected;
    };
  return (row) => {
    const currentCode = currentMedalCode(row);
    return (
      matchesSearch(songSearchText(row)) &&
      (level === "ALL" || Number(row.level) === Number(level)) &&
      (version === "ALL" || row.version_name === version) &&
      matchesMedal(historyMedal, row.medal_code, row.score) &&
      matchesRank(historyRank, row.medal_code, row.score) &&
      matchesMedal(currentMedal, currentCode, row.version_score) &&
      matchesRank(currentRank, currentCode, row.version_score)
    );
  };
}

export function initScoreFilters() {
  refreshScoreSortLabels();
  populateLevels();
  $("#searchInput").addEventListener(
    "input",
    debounce(() => applyFilters(true), 150),
  );
  for (const selector of [
    "#levelFilter",
    "#versionFilter",
    "#medalFilter",
    "#rankFilter",
    "#currentMedalFilter",
    "#currentRankFilter",
  ])
    $(selector).addEventListener("change", () => applyFilters(true));
  $("#scoreSortField").addEventListener("change", () => {
    refreshScoreSortLabels();
    $("#scoreSortOrder").value = DEFAULT_SCORE_SORT_ORDER[$("#scoreSortField").value] || "asc";
    applyFilters(true);
  });
  $("#scoreSortOrder").addEventListener("change", () => applyFilters(true));
  $("#scoreActiveFilterChips").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-clear-filter]");
    if (chip) clearScoreFilter(chip.dataset.clearFilter);
  });
  $("#scoreFilterToggle").addEventListener("click", () => toggleScoreDetailPanel("filter"));
  $("#scoreSortToggle").addEventListener("click", () => toggleScoreDetailPanel("sort"));
  $("#scoreFilterApplyButton").addEventListener("click", () => {
    applyFilters(true);
    closeScoreDetailPanels();
  });
  $("#scoreSortApplyButton").addEventListener("click", () => {
    applyFilters(true);
    closeScoreDetailPanels();
  });
  $("#scoreFilterResetButton").addEventListener("click", () => {
    resetScoreFilters();
    applyFilters(true);
  });
  $("#scoreSortResetButton").addEventListener("click", () => {
    resetScoreSort();
    applyFilters(true);
  });
  $("#scoreList").addEventListener("change", (event) => {
    if (event.target.matches("[data-score-page-select]")) {
      state.scorePage = Number(event.target.value);
      applyFilters(false);
      $("#scoreList").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
}
