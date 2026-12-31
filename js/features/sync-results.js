import { bannerHtml, chartTag } from "./song-card.js?v=20261231007";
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

// One line per kind of record: medal and score, before and after.
function syncUpdateLine(row, kind) {
  const current = kind === "current",
    scoreChanged = current ? row.currentScoreChanged : row.historyScoreChanged,
    medalChanged = current ? row.currentMedalChanged : row.historyMedalChanged;
  if (!scoreChanged && !medalChanged) return "";
  const oldScore = current ? row.oldVersionScore : row.oldHistoryScore,
    newScore = current ? row.newVersionScore : row.newHistoryScore,
    oldMedal = current ? row.oldCurrentMedal : row.oldHistoryMedal,
    newMedal = current ? row.newCurrentMedal : row.newHistoryMedal,
    arrow = '<span class="sync-update-arrow">→</span>';
  return `<div class="sync-update-line"><span class="sync-update-kind">${current ? "今作" : "歴代"}</span><span class="sync-update-medals">${medalChanged ? `${syncMedalHtml(oldMedal, oldScore)}${arrow}${syncMedalHtml(newMedal, newScore)}` : ""}</span><span class="sync-update-scores">${scoreChanged ? `<b>${Number(oldScore)}</b>${arrow}<strong>${Number(newScore)}</strong>` : ""}</span></div>`;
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
        `<article class="sync-update-item"><div class="song-hero is-compact">${bannerHtml(row)}<div class="song-hero-names">${chartTag(row)}<strong class="card-title">${escapeHtml(row.title || "")}</strong></div></div>${syncUpdateLine(row, "history")}${syncUpdateLine(row, "current")}</article>`,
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
