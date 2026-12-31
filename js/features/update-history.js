import { currentUser } from "../api/auth.js?v=20261231024";
import {
  currentChanges,
  deleteUpdateHistory,
  getUpdateHistory,
  listUpdateHistory,
  saveUpdateHistory,
} from "../api/update-history.js?v=20261231024";
import { askConfirm } from "./dialogs.js?v=20261231024";
import { historyRow, icon } from "./song-card.js?v=20261231024";
import { syncUpdateCard } from "./sync-results.js?v=20261231024";
import {
  HISTORY_IMAGE_PAGE_SIZE,
  downloadHistoryImage,
  renderUpdateHistoryImage,
  shareHistoryImage,
} from "../images/update-history.js?v=20261231024";
import { withCurrentBanners } from "../lib/banners.js?v=20261231024";
import { $, escapeHtml } from "../lib/dom.js?v=20261231024";
import { formatDateTime } from "../lib/format.js?v=20261231024";
import { state } from "../state.js?v=20261231024";

// The list and the updated songs of one save are separate dialogs. The image is made from the same save.
let updateHistoryRows = [],
  currentUpdateHistory = null,
  currentUpdateCanvas = null,
  updateHistoryImagePage = 0;

const figure = (label, value) =>
  `<span class="player-rating"><small>${label}</small><strong>${value}</strong></span>`;
const changeOf = (before, after) =>
  before == null || after == null ? 0 : Number((Number(after) - Number(before)).toFixed(2));
const signed = (value) => `${value > 0 ? "+" : ""}${value.toFixed(2)}`;

// The banner is that of the updated song with the highest score.
function updateHistoryRow(row) {
  const isFirst = !row.previous_saved_at,
    psrChange = isFirst ? 0 : changeOf(row.psr_before, row.psr_after),
    id = escapeHtml(row.id),
    time = formatDateTime(row.created_at);
  return historyRow({
    quiet: row.changed_count ? "" : isFirst ? "初回保存" : "今作の更新なし",
    banner: withCurrentBanners(row.songs, state.scores).find((song) => song.banner_url)?.banner_url,
    topHtml: psrChange
      ? `<span>PSR</span><b class="${psrChange > 0 ? "is-up" : "is-down"}">${signed(psrChange)}</b>`
      : "",
    figureHtml: `<strong class="card-score">${Number(row.changed_count) || 0}</strong><span class="history-row-unit">譜面更新</span>`,
    note: `${row.source === "sync" ? "公式同期" : "手動保存"}　${row.game_version_name || ""}`,
    title: time,
    openHtml: `<button class="card-open" type="button" data-update-history-id="${id}" aria-label="${escapeHtml(time)} の更新内容を開く"></button>`,
    actionsHtml: `<button type="button" data-update-history-delete="${id}" aria-label="この履歴を削除">${icon("trash")}</button>`,
  });
}

// A saved change in the shape the sync result rows are drawn from.
function savedChange(row) {
  const field = (kind) => row.fields.find((item) => item.kind === kind),
    score = field("score"),
    medal = field("medal");
  return {
    ...row,
    newVersionScore: Number(row.version_score) || 0,
    oldVersionScore: Number(score ? score.before : row.version_score) || 0,
    oldCurrentMedal: medal ? medal.before : row.current_medal_code,
    currentScoreChanged: Boolean(score),
    currentMedalChanged: Boolean(medal),
  };
}

function renderSavedChanges() {
  const history = currentUpdateHistory,
    changes = currentChanges(history),
    start = updateHistoryImagePage * HISTORY_IMAGE_PAGE_SIZE,
    withChange = (label, before, after) => {
      const change = history.previous_saved_at ? changeOf(before, after) : 0;
      return after == null
        ? ""
        : figure(label, `${Number(after).toFixed(2)}${change ? `<small class="figure-change">${signed(change)}</small>` : ""}`);
    };
  $("#updateHistoryImageTitle").textContent = formatDateTime(history.created_at);
  $("#updateHistorySummary").innerHTML =
    figure("更新", changes.length) +
    withChange("PSR", history.psr_before, history.psr_after) +
    withChange("ポップンクラス", history.official_before, history.official_after);
  $("#updateHistoryChanges").innerHTML =
    changes
      .slice(start, start + HISTORY_IMAGE_PAGE_SIZE)
      .map((row) => syncUpdateCard(savedChange(row)))
      .join("") ||
    `<p class="empty">${history.previous_saved_at ? "更新された譜面はありません。" : "初回保存です。次の保存から、更新された譜面を表示します。"}</p>`;
}

async function refreshUpdateHistoryList() {
  const list = $("#updateHistoryList"),
    status = $("#updateHistoryStatus");
  list.textContent = "読み込み中…";
  try {
    updateHistoryRows = await listUpdateHistory();
    list.innerHTML = updateHistoryRows.length
      ? updateHistoryRows.map(updateHistoryRow).join("")
      : '<p class="empty">更新履歴はまだありません。</p>';
    status.textContent = "";
  } catch (error) {
    list.textContent = "";
    status.textContent = `履歴を読み込めませんでした：${error.message || error}`;
  }
}

async function renderSavedHistoryPage() {
  const status = $("#updateHistoryImageStatus"),
    buttons = [$("#downloadUpdateHistoryButton"), $("#shareUpdateHistoryButton")],
    pageCount = Math.max(1, Math.ceil(currentChanges(currentUpdateHistory).length / HISTORY_IMAGE_PAGE_SIZE));
  renderSavedChanges();
  $("#updateHistoryImagePage").textContent = `${updateHistoryImagePage + 1} / ${pageCount}`;
  $("#updateHistoryImagePagination").hidden = pageCount <= 1;
  $("#updateHistoryImagePrev").disabled = updateHistoryImagePage === 0;
  $("#updateHistoryImageNext").disabled = updateHistoryImagePage >= pageCount - 1;
  status.textContent = "";
  // The image is made ahead of the tap: phones refuse to share when it takes too long after it.
  for (const button of buttons) button.disabled = true;
  currentUpdateCanvas = null;
  const history = currentUpdateHistory,
    page = updateHistoryImagePage,
    isShown = () => history === currentUpdateHistory && page === updateHistoryImagePage;
  try {
    const canvas = await renderUpdateHistoryImage(history, page);
    if (!isShown()) return;
    currentUpdateCanvas = canvas;
    for (const button of buttons) button.disabled = false;
  } catch (error) {
    if (isShown()) status.textContent = `画像を作成できませんでした：${error.message || error}`;
  }
}

async function openUpdateHistoryImage(id) {
  const dialog = $("#updateHistoryImageDialog"),
    status = $("#updateHistoryImageStatus");
  currentUpdateHistory = currentUpdateCanvas = null;
  $("#updateHistoryImageTitle").textContent = "更新内容";
  for (const id of ["#updateHistorySummary", "#updateHistoryChanges"]) $(id).textContent = "";
  $("#updateHistoryImagePagination").hidden = true;
  for (const id of ["#downloadUpdateHistoryButton", "#shareUpdateHistoryButton"]) $(id).disabled = true;
  status.textContent = "履歴を読み込んでいます…";
  $("#updateHistoryDialog").close();
  dialog.showModal();
  try {
    const history = await getUpdateHistory(id);
    currentUpdateHistory = { ...history, changes: withCurrentBanners(history.changes, state.scores) };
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
      if (!(await askConfirm("この更新履歴を削除しますか？"))) return;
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
      $("#updateHistoryImageDialog").scrollTop = 0;
    }
  });
  $("#updateHistoryImageNext").addEventListener("click", async () => {
    updateHistoryImagePage++;
    await renderSavedHistoryPage();
    $("#updateHistoryImageDialog").scrollTop = 0;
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
