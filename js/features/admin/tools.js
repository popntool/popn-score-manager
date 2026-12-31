import { clearMyRegisteredScores } from "../../api/admin.js?v=20261231011";
import { downloadSongMaster, importSongMaster } from "../../api/songs.js?v=20261231011";
import { invalidateUserCache } from "../../api/users.js?v=20261231011";
import { syncWikiDifficultyRange } from "../../api/wiki-sync.js?v=20261231011";
import { currentAdminTab, renderAdmin } from "./list.js?v=20261231011";
import { askConfirm } from "../dialogs.js?v=20261231011";
import { $, writeClipboard } from "../../lib/dom.js?v=20261231011";
import { refreshAuth } from "../../session.js?v=20261231011";
import { state } from "../../state.js?v=20261231011";

async function copyMasterExtractor() {
  const response = await fetch("./tools/popn-master-extractor.txt", { cache: "no-store" });
  if (!response.ok) throw new Error("コードを読み込めませんでした。");
  await writeClipboard(await response.text());
  return "抽出コードをコピーしました。公式サイトのConsoleへ貼り付けてください。";
}

export function initAdminTools() {
  $("#masterFileInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const count = await importSongMaster(file);
      state.scoreDataDirty = true;
      await refreshAuth();
      if (currentAdminTab() === "master") await renderAdmin();
      alert(`${count}曲を曲マスターへ登録・更新しました。`);
    } catch (error) {
      alert(`曲マスター投入に失敗しました：${error.message || error}`);
    } finally {
      event.target.value = "";
    }
  });
  $("#masterDownloadButton").addEventListener("click", async () => {
    try {
      const count = await downloadSongMaster();
      alert(`${count}曲の曲マスターをダウンロードしました。`);
    } catch (error) {
      alert(`曲マスターのダウンロードに失敗しました：${error.message || error}`);
    }
  });
  document.querySelector('[data-copy-tool="master"]').addEventListener("click", () =>
    copyMasterExtractor()
      .then(alert)
      .catch((error) => alert(error.message || error)),
  );
  $("#adminClearMyScoresButton").addEventListener("click", async () => {
    if (
      !(await askConfirm("管理者アカウントに登録されている全スコアデータを削除しますか？\nこの操作は取り消せません。"))
    )
      return;
    try {
      await clearMyRegisteredScores();
      invalidateUserCache();
      state.scoreDataDirty = true;
      await refreshAuth();
      alert("管理者アカウントの登録データをすべて削除しました。");
    } catch (error) {
      alert(`一括削除に失敗しました：${error.message || error}`);
    }
  });
  $("#adminWikiSyncButton").addEventListener("click", async () => {
    if (
      !(await askConfirm(
        "popn.wiki のLv29〜50難易度表を曲マスターへ同期しますか？\n22レベルを順番に取得して統合します。",
      ))
    )
      return;
    const button = $("#adminWikiSyncButton"),
      original = button.textContent;
    button.disabled = true;
    button.textContent = "同期中…";
    try {
      const result = await syncWikiDifficultyRange({
        minLevel: 29,
        maxLevel: 50,
        onProgress: ({ level, index, total }) => {
          button.textContent = `同期中 Lv${level} (${index}/${total})`;
        },
      });
      await renderAdmin();
      const unmatched = (result.unmatched || [])
        .slice(0, 12)
        .map((x) => `・Lv${x.level} ${x.genre} / ${x.title}`)
        .join("\n");
      const failed = (result.failed || []).map((x) => `・Lv${x.level}: ${x.error}`).join("\n");
      alert(
        `wiki同期が完了しました。\n対象 Lv29〜50 / 取得 ${result.parsed}件 / 統合 ${result.matched}件 / 未照合 ${result.unmatched_count}件 / 失敗 ${result.failed_count}レベル${unmatched ? `\n\n未照合（最大12件）\n${unmatched}` : ""}${failed ? `\n\n取得失敗\n${failed}` : ""}`,
      );
    } catch (error) {
      alert(`wiki同期に失敗しました：${error.message || error}`);
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  });
}
