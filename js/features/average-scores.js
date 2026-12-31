import { $ } from "../lib/dom.js?v=20261231018";
import { state } from "../state.js?v=20261231018";

function fillLevels(select, lowest) {
  select.length = 1;
  for (let level = 50; level >= lowest; level--) select.add(new Option(String(level), String(level)));
}

// The end level only offers the start level and above, and moves up with it.
function limitEndLevel() {
  const start = $("#averageLevelFrom").value,
    endInput = $("#averageLevelTo"),
    end = endInput.value;
  fillLevels(endInput, Number(start) || 1);
  endInput.value = start && Number(end) < Number(start) ? start : end;
}

// Compute from the full, unfiltered catalog, not the visible song list or PSR selection.
function showLevelAverages() {
  const startInput = $("#averageLevelFrom"),
    endInput = $("#averageLevelTo"),
    output = $("#averageScoreResult");
  if (!startInput.value || !endInput.value) {
    output.textContent = "開始と終了のレベルを選択してください。";
    return;
  }
  const start = Number(startInput.value),
    end = Number(endInput.value);
  const averages = levelScoreAverages(state.scores, start, end);
  output.innerHTML = `<table class="average-score-table"><thead><tr><th scope="col">レベル</th><th scope="col">歴代スコア</th><th scope="col">今作スコア</th></tr></thead><tbody>${averages.map((row) => `<tr><th scope="row">${row.level}</th><td>${row.historyCount ? row.historyAverage.toFixed(2) : "－"}</td><td>${row.currentCount ? row.currentAverage.toFixed(2) : "－"}</td></tr>`).join("")}</tbody></table>`;
}

// Aggregate per-chart scores from the full catalog; zero scores never contribute.
function levelScoreAverages(rows, start, end) {
  const buckets = new Map();
  for (let level = start; level <= end; level++)
    buckets.set(level, { level, historyTotal: 0, historyCount: 0, currentTotal: 0, currentCount: 0 });
  for (const row of rows) {
    const level = Number(row.level),
      bucket = buckets.get(level);
    if (!bucket) continue;
    // `score` is the stored all-time best, including manual and official scores.
    const history = Math.max(
      Number(row.score) || 0,
      Number(row.official_score) || 0,
      Number(row.manual_history_score) || 0,
      Number(row.version_score) || 0,
    );
    const current = Number(row.version_score) || 0;
    if (Number.isFinite(history) && history > 0) {
      bucket.historyTotal += history;
      bucket.historyCount++;
    }
    if (Number.isFinite(current) && current > 0) {
      bucket.currentTotal += current;
      bucket.currentCount++;
    }
  }
  return [...buckets.values()].reverse().map(({ level, historyTotal, historyCount, currentTotal, currentCount }) => ({
    level,
    historyCount,
    currentCount,
    historyAverage: historyCount ? historyTotal / historyCount : null,
    currentAverage: currentCount ? currentTotal / currentCount : null,
  }));
}

export function initAverageScores() {
  fillLevels($("#averageLevelFrom"), 1);
  fillLevels($("#averageLevelTo"), 1);
  $("#averageLevelFrom").addEventListener("change", limitEndLevel);
  $("#averageScoreButton").addEventListener("click", () => {
    $("#menuDialog").close();
    $("#averageScoreResult").textContent = "表示レベルを選択して「表示する」を押してください。";
    $("#averageScoreDialog").showModal();
  });
  $("#averageScoreShowButton").addEventListener("click", showLevelAverages);
}
