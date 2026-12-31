import { $, escapeHtml } from "../lib/dom.js?v=20261231020";
import { state } from "../state.js?v=20261231020";

function fillLevels(select, lowest) {
  select.length = 0;
  for (let level = 50; level >= lowest; level--) select.add(new Option(String(level), String(level)));
}

// The end level only offers the start level and above, and moves up with it.
function limitEndLevel() {
  const start = $("#averageLevelFrom").value,
    endInput = $("#averageLevelTo"),
    end = endInput.value;
  fillLevels(endInput, Number(start));
  endInput.value = Number(end) < Number(start) ? start : end;
}

// Compute from the full, unfiltered catalog, not the visible song list or PSR selection.
// The backdrop of a level is the banner of its best song.
function showLevelAverages() {
  const start = Number($("#averageLevelFrom").value),
    end = Number($("#averageLevelTo").value),
    figure = (label, average, count) =>
      `<span class="level-figure"><small>${label}</small><b>${count ? average.toFixed(2) : "－"}</b><small>${count ? `${count.toLocaleString("ja-JP")}譜面` : "記録なし"}</small></span>`;
  $("#averageScoreResult").innerHTML =
    levelScoreAverages(state.scores, start, end)
      .filter((row) => row.historyCount || row.currentCount)
      .map(
        (row) =>
          `<article class="score-card level-row">${row.banner ? `<img class="card-backdrop" src="${escapeHtml(row.banner)}" alt="" loading="lazy">` : ""}<strong class="level-number"><small>Lv</small>${row.level}</strong>${figure("歴代", row.historyAverage, row.historyCount)}${figure("今作", row.currentAverage, row.currentCount)}</article>`,
      )
      .join("") || '<p class="empty">このレベルの記録はありません。</p>';
}

// Aggregate per-chart scores from the full catalog; zero scores never contribute.
function levelScoreAverages(rows, start, end) {
  const buckets = new Map();
  for (let level = start; level <= end; level++)
    buckets.set(level, { level, historyTotal: 0, historyCount: 0, currentTotal: 0, currentCount: 0, best: 0, banner: "" });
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
    if (history > bucket.best && row.banner_url) {
      bucket.best = history;
      bucket.banner = row.banner_url;
    }
    if (Number.isFinite(history) && history > 0) {
      bucket.historyTotal += history;
      bucket.historyCount++;
    }
    if (Number.isFinite(current) && current > 0) {
      bucket.currentTotal += current;
      bucket.currentCount++;
    }
  }
  return [...buckets.values()].reverse().map(({ level, banner, historyTotal, historyCount, currentTotal, currentCount }) => ({
    level,
    banner,
    historyCount,
    currentCount,
    historyAverage: historyCount ? historyTotal / historyCount : null,
    currentAverage: currentCount ? currentTotal / currentCount : null,
  }));
}

export function initAverageScores() {
  fillLevels($("#averageLevelFrom"), 1);
  fillLevels($("#averageLevelTo"), 1);
  $("#averageLevelFrom").value = "1";
  $("#averageLevelTo").value = "50";
  $("#averageLevelFrom").addEventListener("change", () => {
    limitEndLevel();
    showLevelAverages();
  });
  $("#averageLevelTo").addEventListener("change", showLevelAverages);
  $("#averageScoreButton").addEventListener("click", () => {
    $("#menuDialog").close();
    showLevelAverages();
    $("#averageScoreDialog").showModal();
  });
}
