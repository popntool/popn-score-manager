import { CHART_LABELS } from "../lib/charts.js?v=20261231007";
import { $, escapeHtml } from "../lib/dom.js?v=20261231007";
import { COOL_PERFECT, currentMedalCode, isCoolPerfect, medalInfo } from "../lib/medals.js?v=20261231007";

export function storedSyncRow(row) {
  return row && !String(row.id || "").startsWith("catalog:") && String(row.source || "") !== "catalog";
}

function syncRowKey(row) {
  return `${row.song_id || row.id}|${String(row.chart || "").toUpperCase()}`;
}

export function snapshotRegisteredSyncRows(rows) {
  return new Map(
    rows.filter(storedSyncRow).map((row) => [
      syncRowKey(row),
      {
        song_id: row.song_id,
        master_key: row.master_key,
        chart: row.chart,
        title: row.title,
        genre: row.genre,
        artist: row.artist,
        banner_url: row.banner_url,
        level: row.level,
        score: Number(row.score) || 0,
        version_score: Number(row.version_score) || 0,
        medal_code: String(row.medal_code || "none"),
        current_clear_status: String(row.current_clear_status || "failed"),
        current_medal_code: String(currentMedalCode(row) || "none"),
      },
    ]),
  );
}

export function collectSyncUpdates(before, afterRows) {
  const updates = [];
  for (const row of afterRows) {
    const old = before.get(syncRowKey(row));
    if (!old) continue;
    const newVersionScore = Number(row.version_score) || 0,
      newHistoryScore = Number(row.score) || 0,
      newCurrentMedal = String(currentMedalCode(row) || "none"),
      newHistoryMedal = String(row.medal_code || "none");
    const currentScoreChanged = newVersionScore > old.version_score,
      historyScoreChanged = newHistoryScore > old.score,
      currentMedalChanged = old.current_medal_code !== newCurrentMedal && newCurrentMedal !== "none",
      historyMedalChanged = old.medal_code !== newHistoryMedal && newHistoryMedal !== "none";
    if (!currentScoreChanged && !historyScoreChanged && !currentMedalChanged && !historyMedalChanged) continue;
    const sortScore = Math.max(
      currentScoreChanged ? newVersionScore : 0,
      historyScoreChanged ? newHistoryScore : 0,
      newVersionScore,
      newHistoryScore,
    );
    updates.push({
      ...row,
      currentScoreChanged,
      historyScoreChanged,
      currentMedalChanged,
      historyMedalChanged,
      oldVersionScore: old.version_score,
      newVersionScore,
      oldHistoryScore: old.score,
      newHistoryScore,
      oldCurrentMedal: old.current_medal_code,
      newCurrentMedal,
      oldHistoryMedal: old.medal_code,
      newHistoryMedal,
      sortScore,
    });
  }
  return updates.sort(
    (a, b) =>
      Number(b.sortScore || 0) - Number(a.sortScore || 0) ||
      String(a.title || "").localeCompare(String(b.title || ""), "ja"),
  );
}

function syncMedalHtml(code, score) {
  const info = isCoolPerfect(score) ? COOL_PERFECT : medalInfo(code);
  return `<span class="sync-update-medal">${info.url ? `<img src="${escapeHtml(info.url)}" alt="${escapeHtml(info.label)}" title="${escapeHtml(info.label)}">` : '<span class="sync-update-medal-empty">－</span>'}</span>`;
}

function syncUpdateBlock(row, kind) {
  const current = kind === "current",
    scoreChanged = current ? row.currentScoreChanged : row.historyScoreChanged,
    medalChanged = current ? row.currentMedalChanged : row.historyMedalChanged;
  if (!scoreChanged && !medalChanged) return "";
  const scoreLabel = current ? "今作スコア" : "歴代スコア",
    medalLabel = current ? "今作メダル" : "歴代メダル",
    oldScore = current ? row.oldVersionScore : row.oldHistoryScore,
    newScore = current ? row.newVersionScore : row.newHistoryScore,
    oldMedal = current ? row.oldCurrentMedal : row.oldHistoryMedal,
    newMedal = current ? row.newCurrentMedal : row.newHistoryMedal;
  return `<div class="sync-update-change-block"><div class="sync-update-heading-grid"><div class="sync-update-heading-cell">${scoreChanged ? `<span>${scoreLabel}</span>` : ""}</div><div class="sync-update-heading-cell">${medalChanged ? `<span>${medalLabel}</span>` : ""}</div></div><div class="sync-update-value-grid"><div class="sync-update-value-cell sync-update-score-value">${scoreChanged ? `<b>${Number(oldScore).toLocaleString("ja-JP")}</b><span>→</span><b class="is-new">${Number(newScore).toLocaleString("ja-JP")}</b>` : ""}</div><div class="sync-update-value-cell sync-update-medal-value">${medalChanged ? `${syncMedalHtml(oldMedal, oldScore)}<span class="sync-update-arrow">→</span>${syncMedalHtml(newMedal, newScore)}` : ""}</div></div></div>`;
}

export function showSyncUpdates(updates) {
  if (!updates.length) return false;
  const dialog = $("#syncUpdateDialog"),
    list = $("#syncUpdateList"),
    count = $("#syncUpdateCount");
  if (!dialog || !list || !count) return false;
  count.textContent = `${updates.length}件更新`;
  list.innerHTML = updates
    .map(
      (row) =>
        `<article class="sync-update-item"><div class="sync-update-top"><div class="sync-update-thumb">${row.banner_url ? `<img class="sync-update-banner" src="${escapeHtml(row.banner_url)}" alt="${escapeHtml(row.title || "")}" loading="lazy">` : '<div class="sync-update-banner sync-update-no-banner">♪</div>'}</div><div class="sync-update-chart-level"><span class="sync-update-chart ${escapeHtml(String(row.chart || "").toLowerCase())}">${escapeHtml(CHART_LABELS[row.chart] || row.chart || "")}</span><span class="sync-update-level">${escapeHtml(row.level || "-")}</span></div><strong class="sync-update-song-title">${escapeHtml(row.title || "")}</strong></div><div class="sync-update-changes">${syncUpdateBlock(row, "current")}${syncUpdateBlock(row, "history")}</div></article>`,
    )
    .join("");
  dialog.hidden = false;
  dialog.showModal();
  return true;
}

export function showSyncFailures(result) {
  const dialog = $("#syncFailureDialog"),
    summary = $("#syncFailureSummary"),
    list = $("#syncFailureList");
  if (!dialog || !summary || !list) return false;
  const details = Array.isArray(result?.failed_details) ? result.failed_details : [];
  summary.textContent = `同期は一部完了しました。保存 ${Number(result?.saved) || 0}譜面／保存できなかった譜面 ${Number(result?.failed) || 0}譜面／曲マスター未登録 ${Number(result?.unmatched) || 0}譜面です。保存できなかった譜面の記録は変更されていません。`;
  list.innerHTML = details.length
    ? details
        .map(
          (row, i) =>
            `<article class="sync-failure-item"><div class="sync-failure-title"><b>${i + 1}. ${escapeHtml(row.title || "曲名不明")}</b><span>${escapeHtml(row.chart || "-")}</span></div>${row.genre ? `<div class="sync-failure-meta"><small>ジャンル</small><span>${escapeHtml(row.genre)}</span></div>` : ""}${row.artist ? `<div class="sync-failure-meta"><small>アーティスト</small><span>${escapeHtml(row.artist)}</span></div>` : ""}<div class="sync-failure-values"><span>歴代 ${Number(row.score || 0).toLocaleString("ja-JP")}</span><span>今作 ${Number(row.version_score || 0).toLocaleString("ja-JP")}</span></div><details><summary>エラー内容</summary><code>${escapeHtml(row.error || "保存処理でエラーが発生しました。")}</code></details></article>`,
        )
        .join("")
    : '<p class="empty">失敗した譜面の詳細を取得できませんでした。</p>';
  dialog.showModal();
  return true;
}

export function initSyncResults() {
  $("#syncUpdateCloseButton")?.addEventListener("click", () => $("#syncUpdateDialog")?.close());
}
