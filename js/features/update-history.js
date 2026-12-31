import { currentUser } from "../api/auth.js?v=20261231017";
import {
  currentChanges,
  deleteUpdateHistory,
  getUpdateHistory,
  listUpdateHistory,
  saveUpdateHistory,
} from "../api/update-history.js?v=20261231017";
import {
  HISTORY_IMAGE_PAGE_SIZE,
  downloadHistoryImage,
  renderUpdateHistoryImage,
  shareHistoryImage,
} from "../images/update-history.js?v=20261231017";
import { $, escapeHtml } from "../lib/dom.js?v=20261231017";
import { formatDateTime } from "../lib/format.js?v=20261231017";
import { state } from "../state.js?v=20261231017";

// The list and the PNG preview are separate dialogs. Only a saved snapshot is shown in the preview.
let updateHistoryRows = [],
  currentUpdateHistory = null,
  currentUpdateCanvas = null,
  updateHistoryImagePage = 0;

async function refreshUpdateHistoryList() {
  const list = $("#updateHistoryList"),
    status = $("#updateHistoryStatus");
  list.textContent = "読み込み中…";
  try {
    updateHistoryRows = await listUpdateHistory();
    list.innerHTML = updateHistoryRows.length
      ? updateHistoryRows
          .map(
            (row) =>
              `<div class="update-history-entry"><button class="update-history-entry-main" type="button" aria-label="更新履歴の画像を開く" data-update-history-id="${escapeHtml(row.id)}"><span><strong>${escapeHtml(formatDateTime(row.created_at))}</strong><small>${row.previous_saved_at ? `${row.source === "sync" ? "公式同期" : "手動保存"}　${escapeHtml(row.game_version_name || "")}　・　${Number(row.changed_count) || 0}譜面更新` : `初回保存（基準データ）　${escapeHtml(row.game_version_name || "")}`}</small></span><span class="update-history-entry-open">›</span></button><button class="update-history-entry-delete" type="button" data-update-history-delete="${escapeHtml(row.id)}" aria-label="この履歴を削除">削除</button></div>`,
          )
          .join("")
      : '<p class="empty">更新履歴はまだありません。</p>';
    status.textContent = "";
  } catch (error) {
    list.textContent = "";
    status.textContent = `履歴を読み込めませんでした：${error.message || error}`;
  }
}

async function renderSavedHistoryPage() {
  const status = $("#updateHistoryImageStatus"),
    img = $("#updateHistoryImagePreview"),
    pageCount = Math.max(1, Math.ceil(currentChanges(currentUpdateHistory).length / HISTORY_IMAGE_PAGE_SIZE));
  status.textContent = "画像を作成しています…";
  img.hidden = true;
  currentUpdateCanvas = null;
  try {
    const canvas = await renderUpdateHistoryImage(currentUpdateHistory, updateHistoryImagePage);
    currentUpdateCanvas = canvas;
    img.src = canvas.toDataURL("image/jpeg", 0.9);
    img.hidden = false;
    status.textContent = "";
    $("#updateHistoryImagePage").textContent = `${updateHistoryImagePage + 1} / ${pageCount}`;
    $("#updateHistoryImagePagination").hidden = pageCount <= 1;
    $("#updateHistoryImagePrev").disabled = updateHistoryImagePage === 0;
    $("#updateHistoryImageNext").disabled = updateHistoryImagePage >= pageCount - 1;
    $("#downloadUpdateHistoryButton").disabled = false;
    $("#shareUpdateHistoryButton").disabled = false;
  } catch (error) {
    status.textContent = `画像を表示できませんでした：${error.message || error}`;
  }
}

async function openUpdateHistoryImage(id) {
  const dialog = $("#updateHistoryImageDialog"),
    status = $("#updateHistoryImageStatus");
  status.textContent = "履歴を読み込んでいます…";
  $("#updateHistoryDialog").close();
  dialog.showModal();
  try {
    currentUpdateHistory = await getUpdateHistory(id);
    updateHistoryImagePage = 0;
    await renderSavedHistoryPage();
  } catch (error) {
    status.textContent = `履歴を開けませんでした：${error.message || error}`;
  }
}

export function initUpdateHistory() {
  $("#updateHistoryButton").addEventListener("click", async () => {
    if (!(await currentUser())) {
      alert("ログインしてください。");
      return;
    }
    $("#menuDialog").close();
    $("#updateHistoryDialog").showModal();
    await refreshUpdateHistoryList();
  });
  $("#updateHistoryList").addEventListener("click", async (event) => {
    const deleteButton = event.target.closest("[data-update-history-delete]");
    if (deleteButton) {
      if (deleteButton.disabled) return;
      if (!confirm("この更新履歴を削除しますか？")) return;
      deleteButton.disabled = true;
      $("#updateHistoryStatus").textContent = "削除しています…";
      try {
        await deleteUpdateHistory(deleteButton.dataset.updateHistoryDelete);
        await refreshUpdateHistoryList();
        $("#updateHistoryStatus").textContent = "削除しました。";
      } catch (error) {
        $("#updateHistoryStatus").textContent = `削除できませんでした：${error.message || error}`;
        deleteButton.disabled = false;
      }
      return;
    }
    const entry = event.target.closest("[data-update-history-id]");
    if (entry) openUpdateHistoryImage(entry.dataset.updateHistoryId);
  });
  $("#saveUpdateHistoryButton").addEventListener("click", async (event) => {
    const button = event.currentTarget,
      status = $("#updateHistoryStatus");
    button.disabled = true;
    status.textContent = "現在の登録データとの差分を保存しています…";
    try {
      const id = await saveUpdateHistory({
        rows: state.scores,
        version: state.selectedGameVersion,
        official: state.officialPopnClass,
        source: "manual",
      });
      await openUpdateHistoryImage(id);
    } catch (error) {
      status.textContent = `保存できませんでした：${error.message || error}`;
    } finally {
      button.disabled = false;
    }
  });
  $("#updateHistoryImagePrev").addEventListener("click", async () => {
    if (updateHistoryImagePage > 0) {
      updateHistoryImagePage--;
      await renderSavedHistoryPage();
    }
  });
  $("#updateHistoryImageNext").addEventListener("click", async () => {
    updateHistoryImagePage++;
    await renderSavedHistoryPage();
  });
  $("#updateHistoryImageBack").addEventListener("click", async () => {
    $("#updateHistoryImageDialog").close();
    $("#updateHistoryDialog").showModal();
    await refreshUpdateHistoryList();
  });
  $("#downloadUpdateHistoryButton").addEventListener("click", async () => {
    if (!currentUpdateCanvas || !currentUpdateHistory) return;
    try {
      await downloadHistoryImage(currentUpdateCanvas, { ...currentUpdateHistory, _page: updateHistoryImagePage });
    } catch (error) {
      $("#updateHistoryImageStatus").textContent = error.message || String(error);
    }
  });
  $("#shareUpdateHistoryButton").addEventListener("click", async () => {
    if (!currentUpdateCanvas || !currentUpdateHistory) return;
    try {
      const result = await shareHistoryImage(currentUpdateCanvas, {
        ...currentUpdateHistory,
        _page: updateHistoryImagePage,
      });
      if (result === "downloaded")
        $("#updateHistoryImageStatus").textContent = "共有機能が使えないため、画像を保存しました。";
      else if (result === "cancelled") $("#updateHistoryImageStatus").textContent = "共有をキャンセルしました。";
    } catch (error) {
      if (error?.name !== "AbortError") $("#updateHistoryImageStatus").textContent = error.message || String(error);
    }
  });
}
