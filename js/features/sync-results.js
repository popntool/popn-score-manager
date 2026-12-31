import {
  bannerHtml,
  cardFoot,
  chartTag,
  currentRecord,
  isUnplayed,
  medalHtml,
  rankHtml,
} from "./song-card.js?v=20270101003";
import { $, escapeHtml } from "../lib/dom.js?v=20270101003";
import { currentMedalCode, isSameMedal } from "../lib/medals.js?v=20270101003";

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
      currentMedalChanged = !isSameMedal(old.current_medal_code, newCurrentMedal) && newCurrentMedal !== "none",
      historyMedalChanged = !isSameMedal(old.medal_code, newHistoryMedal) && newHistoryMedal !== "none";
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

const ARROW = '<span class="sync-update-arrow">→</span>';

// The same row as in the score list, with the previous record and the gain above the new one.
// An updated all-time record gets a line of its own.
export function syncUpdateCard(row) {
  const current = currentRecord(row),
    before = { score: row.oldVersionScore, code: row.oldCurrentMedal },
    gain = row.newVersionScore - row.oldVersionScore,
    changed = row.currentScoreChanged || row.currentMedalChanged,
    historyChanged = row.historyScoreChanged || row.historyMedalChanged;
  const top = !changed
    ? ""
    : `<span class="card-history">前回 ${isUnplayed(before) ? "<b>－</b>" : `${medalHtml(before)}<b>${before.score}</b>`}</span><b class="sync-update-gain">${row.currentScoreChanged ? `${gain > 0 ? "+" : ""}${gain.toLocaleString("ja-JP")}` : "<small>メダル更新</small>"}</b>`;
  const history = !historyChanged
    ? ""
    : `<div class="sync-update-best"><span>歴代更新</span><span class="card-history">${medalHtml({ score: row.oldHistoryScore, code: row.oldHistoryMedal })}<b>${row.oldHistoryScore}</b>${ARROW}${medalHtml({ score: row.newHistoryScore, code: row.newHistoryMedal })}<b>${row.newHistoryScore}</b></span></div>`;
  return `<article class="score-card${historyChanged ? " has-best" : ""}">
 ${bannerHtml(row)}
 <div class="card-record"><div class="card-record-top">${top}</div>
 <div class="card-current">${isUnplayed(current) ? '<span class="card-no-play">NO PLAY</span>' : `${medalHtml(current)}${rankHtml(current)}<strong class="card-score">${current.score}</strong>`}</div></div>
 ${cardFoot(row)}${history}
</article>`;
}

const PENDING_REASONS = {
  song: () => "曲が未登録",
  chart: () => "パートが未登録",
  level: (row) => `難易度が登録と違う（登録 ${row.current_level}）`,
  info: () => "ジャンルかアーティストが登録と違う",
};

function pendingSection(pending) {
  if (!pending.length) return "";
  return `<section class="sync-pending"><h3>承認待ち ${pending.length}譜面</h3><p>管理者に依頼を送りました。承認されると自動で登録されます。</p><ul>${pending
    .map(
      (row) =>
        `<li><div><b>${escapeHtml(row.title)}</b>${chartTag({ ...row, level: Number(row.level) || "" })}</div><small>${escapeHtml(PENDING_REASONS[row.reason]?.(row) || "")}</small></li>`,
    )
    .join("")}</ul></section>`;
}

export function showSyncUpdates(updates, pending = []) {
  if (!updates.length && !pending.length) return false;
  const dialog = $("#syncUpdateDialog"),
    list = $("#syncUpdateList"),
    summary = $("#syncUpdateSummary");
  if (!dialog || !list || !summary) return false;
  const count = (test) => updates.filter(test).length;
  summary.innerHTML = [
    ["更新", updates.length],
    ["スコア", count((row) => row.currentScoreChanged)],
    ["メダル", count((row) => row.currentMedalChanged)],
    ["歴代更新", count((row) => row.historyScoreChanged || row.historyMedalChanged)],
  ]
    .map(([label, value]) => `<span class="player-rating"><small>${label}</small><strong>${value}</strong></span>`)
    .join("");
  list.innerHTML = pendingSection(pending) + updates.map(syncUpdateCard).join("");
  dialog.hidden = false;
  dialog.showModal();
  return true;
}

export function showSyncFailures(result, pending = []) {
  const dialog = $("#syncFailureDialog"),
    summary = $("#syncFailureSummary"),
    list = $("#syncFailureList");
  if (!dialog || !summary || !list) return false;
  const details = Array.isArray(result?.failed_details) ? result.failed_details : [];
  summary.textContent = `同期は一部完了しました。保存 ${Number(result?.saved) || 0}譜面／保存できなかった譜面 ${Number(result?.failed) || 0}譜面／承認待ち ${Number(result?.unmatched) || 0}譜面です。保存できなかった譜面の記録は変更されていません。`;
  list.innerHTML = details.length
    ? details
        .map(
          (row, i) =>
            `<article class="sync-failure-item"><div class="sync-failure-title"><b>${i + 1}. ${escapeHtml(row.title || "曲名不明")}</b><span>${escapeHtml(row.chart || "-")}</span></div>${row.genre ? `<div class="sync-failure-meta"><small>ジャンル</small><span>${escapeHtml(row.genre)}</span></div>` : ""}${row.artist ? `<div class="sync-failure-meta"><small>アーティスト</small><span>${escapeHtml(row.artist)}</span></div>` : ""}<div class="sync-failure-values"><span>歴代 ${Number(row.score || 0).toLocaleString("ja-JP")}</span><span>今作 ${Number(row.version_score || 0).toLocaleString("ja-JP")}</span></div><details><summary>エラー内容</summary><code>${escapeHtml(row.error || "保存処理でエラーが発生しました。")}</code></details></article>`,
        )
        .join("")
    : '<p class="empty">失敗した譜面の詳細を取得できませんでした。</p>';
  list.insertAdjacentHTML("beforeend", pendingSection(pending));
  dialog.showModal();
  return true;
}

export function initSyncResults() {
  $("#syncUpdateCloseButton")?.addEventListener("click", () => $("#syncUpdateDialog")?.close());
}
