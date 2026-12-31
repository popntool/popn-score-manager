import { saveOfficialPopnClass } from "../api/auth.js?v=20261231021";
import { loadScoreCatalogCached } from "../api/catalog-cache.js?v=20261231021";
import { savePsrSnapshot } from "../api/psr-history.js?v=20261231021";
import { diagnoseSyncMatches, syncScores } from "../api/scores.js?v=20261231021";
import { requireDb } from "../api/supabase.js?v=20261231021";
import { saveUpdateHistory } from "../api/update-history.js?v=20261231021";
import { invalidateUserCache } from "../api/users.js?v=20261231021";
import {
  collectSyncUpdates,
  showSyncFailures,
  showSyncUpdates,
  snapshotRegisteredSyncRows,
  storedSyncRow,
} from "./sync-results.js?v=20261231021";
import { refreshAuth } from "../session.js?v=20261231021";
import { state } from "../state.js?v=20261231021";

function syncNotice() {
  let box = document.querySelector("#syncSaveNotice");
  if (box) return box;
  const retry = document.querySelector("#psmLoadingRetry");
  if (retry) {
    retry.hidden = true;
    retry.style.setProperty("display", "none", "important");
  }
  window.psmLoading?.status("同期したスコアを保存しています");
  box = document.createElement("div");
  box.id = "syncSaveNotice";
  Object.assign(box.style, {
    position: "fixed",
    left: "12px",
    right: "12px",
    bottom: "12px",
    zIndex: "2147483647",
    maxWidth: "520px",
    margin: "0 auto",
    padding: "12px 14px",
    border: "2px solid var(--line,#334b93)",
    borderRadius: "12px",
    background: "var(--page,#fff)",
    color: "var(--text,#17244d)",
    boxShadow: "0 4px 18px #0004",
    fontSize: "14px",
  });
  box.innerHTML =
    '<strong>スコアを保存中</strong><div data-sync-save-status>準備中…</div><progress data-sync-save-progress value="0" max="1" style="width:100%;margin-top:6px"></progress>';
  document.body.appendChild(box);
  return box;
}

// Genre, title, artist and chart without spaces or invisible characters.
function songIdentity(row, chart) {
  return [row.genre, row.title, row.artist, chart]
    .map((v) =>
      String(v || "")
        .normalize("NFKC")
        .replace(/[\s\u00ad\u200b-\u200d\u2060\ufeff]+/g, "")
        .toLocaleLowerCase("ja-JP"),
    )
    .join("|");
}

// Never lower a saved current-version score, and never erase a saved medal.
function protectRegisteredSyncValues(records, registeredRows) {
  const byMaster = new Map(),
    byIdentity = new Map();
  for (const row of registeredRows.filter(storedSyncRow)) {
    const chart = String(row.chart || "").toUpperCase(),
      master = String(row.master_key || ""),
      identity = songIdentity(row, chart);
    if (master) byMaster.set(`${master}|${chart}`, row);
    if (identity !== `|||${chart.toLowerCase()}`) byIdentity.set(identity, row);
  }
  return records.map((record) => {
    const chart = String(record.chart || "").toUpperCase(),
      old = byMaster.get(`${record.master_key || ""}|${chart}`) || byIdentity.get(songIdentity(record, chart));
    if (!old) return record;
    const next = { ...record },
      incomingVersion = Number(record.version_score) || 0,
      storedVersion = Number(old.version_score) || 0;
    if (incomingVersion < storedVersion) {
      next.version_score = storedVersion;
      next.current_clear_status = old.current_clear_status || "failed";
    }
    if (
      String(next.medal_code || "none").toLowerCase() === "none" &&
      String(old.medal_code || "none").toLowerCase() !== "none"
    )
      next.medal_code = old.medal_code;
    return next;
  });
}

// Classify metadata *before* any score RPC. Failure to classify aborts the sync (fail closed).
async function identifyHeldSyncSongs(records) {
  const { data, error } = await requireDb().rpc("inspect_sync_review_records", { p_records: records });
  if (error) throw new Error(`曲情報の安全確認に失敗しました（保存はしていません）：${error.message}`);
  const rows = Array.isArray(data) ? data : [];
  const keyOf = (x) => [x.master_key, x.genre, x.title, x.artist].map((v) => String(v ?? "")).join("\u001f");
  const held = new Map(rows.map((row) => [keyOf(row), row]));
  const normal = [],
    excluded = [];
  for (const record of records) {
    const issue = held.get(keyOf(record));
    if (issue)
      excluded.push({
        ...record,
        reason: "曲情報の照合不一致（保存保留）",
        registered_genre: issue.registered_genre || "",
        registered_artist: issue.registered_artist || "",
      });
    else normal.push(record);
  }
  if (rows.length && !excluded.length)
    throw new Error("曲情報の保留対象を特定できませんでした。誤保存防止のため同期を中止しました。");
  return { normal, excluded, issues: [...new Map(rows.map((row) => [keyOf(row), row])).values()] };
}

async function notifySyncReviewIssues(issues) {
  let failed = 0;
  for (const issue of issues) {
    try {
      const { error } = await requireDb().rpc("report_sync_review_item", {
        p_master_key: issue.master_key || "",
        p_genre: issue.genre || "",
        p_title: issue.title || "",
        p_artist: issue.artist || "",
      });
      if (error) throw error;
    } catch (error) {
      failed++;
      console.warn("曲情報の管理者通知に失敗", error);
    }
  }
  return failed;
}

export async function importHash() {
  const marker = "#popn-sync-gzip=";
  if (!location.hash.startsWith(marker)) return;
  const notice = syncNotice(),
    status = notice.querySelector("[data-sync-save-status]"),
    progress = notice.querySelector("[data-sync-save-progress]");
  try {
    const binary = atob(decodeURIComponent(location.hash.slice(marker.length))),
      bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0)),
      text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text(),
      payload = JSON.parse(text);
    if (payload.type !== "POPN_SCORE_SYNC" || !Array.isArray(payload.records))
      throw new Error("同期データが不正です。");
    const source = new URL(payload.source_url || "https://invalid.example/");
    const sourcePath = source.pathname;
    const syncVersion = state.gameVersions.find((v) => v.sync_path === sourcePath);
    if (source.origin !== "https://p.eagate.573.jp" || !/^\/game\/popn\/popn[0-9]+\/$/.test(sourcePath) || !syncVersion)
      throw new Error("同期元の公式サイトURLが未登録です。管理者にURLの登録を依頼してください。保存はしていません。");
    const syncBeforeRows =
      state.selectedGameVersion?.id === syncVersion.id
        ? state.scores
        : await loadScoreCatalogCached(state.myUserId, syncVersion);
    const syncBefore = snapshotRegisteredSyncRows(syncBeforeRows);
    const safeRecords = protectRegisteredSyncValues(payload.records, syncBeforeRows);
    const syncedOfficialPopnClass = Number(payload.popn_class),
      hasOfficialPopnClass =
        payload.popn_class !== null &&
        payload.popn_class !== undefined &&
        Number.isFinite(syncedOfficialPopnClass) &&
        syncedOfficialPopnClass >= 0;
    history.replaceState(null, "", location.pathname + location.search);
    progress.max = Math.max(
      1,
      payload.records.filter(
        (x) =>
          Number(x.score) > 0 ||
          Number(x.version_score) > 0 ||
          String(x.medal_code || "none").toLowerCase() !== "none" ||
          String(x.rank_code || "none").toLowerCase() !== "none",
      ).length,
    );
    status.textContent = `0/${progress.max}譜面を保存する準備中`;
    const diagnosis = await diagnoseSyncMatches(safeRecords);
    const diagnosticText = `同期照合（譜面数）\nキー一致 ${diagnosis.key_match}／3項目・曲名＋アーティスト一致 ${diagnosis.identity_match}／要確認 ${diagnosis.title_only_match}／未登録 ${diagnosis.unmatched}`;
    status.textContent = diagnosticText.replaceAll("\n", "・");
    const heldSync = await identifyHeldSyncSongs(safeRecords);
    const reportFailures = await notifySyncReviewIssues(heldSync.issues);
    const result = await syncScores(
      heldSync.normal,
      (info) => {
        progress.max = Math.max(1, info.total);
        progress.value = info.done;
        status.textContent = `${info.done}/${info.total}譜面を${syncVersion.name}へ保存中${info.retrying ? "・通信状況に応じて自動再送しています" : ""}`;
      },
      syncVersion,
    ); // Merge safety holds into the existing saved/failed result shown to users.
    result.failed += heldSync.excluded.length;
    result.failed_details.push(
      ...heldSync.excluded.map((row) => ({
        master_key: row.master_key,
        genre: row.genre,
        title: row.title,
        artist: row.artist,
        chart: row.chart,
        score: row.score,
        version_score: row.version_score,
        error: "曲情報の照合不一致。修正後に再同期してください。",
      })),
    );
    if (reportFailures) {
      console.warn(`${reportFailures}件の修正依頼を管理者へ通知できませんでした`);
      result.failed_details.forEach((row) => {
        if (row.error === "曲情報の照合不一致。修正後に再同期してください。")
          row.error += " 管理者への自動通知にも失敗しました。";
      });
    }
    invalidateUserCache();
    if (hasOfficialPopnClass && syncVersion.is_current) await saveOfficialPopnClass(syncedOfficialPopnClass);
    progress.value = progress.max;
    status.textContent = `${syncVersion.name}へ保存完了：${result.saved}譜面・曲マスター未登録 ${result.unmatched}譜面（条件を満たすデータを仮保存）${hasOfficialPopnClass ? `・ポップンクラス ${syncedOfficialPopnClass.toFixed(2)}` : ""}`;
    try {
      if (result.saved > 0) {
        state.selectedGameVersion = syncVersion;
        localStorage.setItem("popn-game-version", syncVersion.id);
        state.scoreDataDirty = true;
      }
      await refreshAuth();
    } catch (refreshError) {
      console.error("Score reload after sync failed", refreshError);
      status.textContent += "・画面の更新に失敗しました（再読み込みしてください）";
    }
    if (result.saved > 0 && state.selectedGameVersion?.id === syncVersion.id) {
      try {
        await saveUpdateHistory({
          rows: state.scores,
          version: syncVersion,
          official: syncedOfficialPopnClass,
          source: "sync",
        });
        status.textContent += "・更新履歴を保存しました";
      } catch (historyError) {
        console.error("Update history save failed", historyError);
        status.textContent += "・更新履歴を保存できませんでした";
      }
    }
    if (!result.failed && result.saved && state.selectedGameVersion?.id === syncVersion.id) {
      try {
        const saved = await savePsrSnapshot(state.scores, syncedOfficialPopnClass, { automatic: true });
        if (saved === "saved") status.textContent += "・PSR履歴を自動保存しました";
      } catch (snapshotError) {
        console.error("PSR snapshot save failed", snapshotError);
        status.textContent += "・PSR履歴の保存に失敗しました";
      }
    }
    notice.querySelector("strong").textContent = result.failed ? "スコアの一部を保存しました" : "同期完了";
    if (result.failed) {
      if (!showSyncFailures(result))
        alert(
          `同期は一部完了しました。保存 ${result.saved}譜面／保存できなかった譜面 ${result.failed}譜面／曲マスター未登録 ${result.unmatched}譜面（仮保存対象は承認後に反映）。曲情報の保留分は管理者による修正後、その他の失敗分は時間をおいて再同期してください。`,
        );
    } else {
      const updates = collectSyncUpdates(syncBefore, state.scores);
      if (!showSyncUpdates(updates))
        alert(
          `同期完了：${syncVersion.name}へ${result.saved}譜面を保存しました。曲マスター未登録 ${result.unmatched}譜面（仮保存対象は承認後に反映）。${hasOfficialPopnClass ? ` ポップンクラス ${syncedOfficialPopnClass.toFixed(2)}。` : ""}`,
        );
    }
    notice.remove();
  } catch (error) {
    status.textContent = `保存エラー：${error.message || error}`;
    notice.querySelector("strong").textContent = "同期データの保存に失敗しました";
    alert(`同期に失敗しました：${error.message || error}`);
  }
}
