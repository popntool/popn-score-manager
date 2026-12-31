import { currentUser } from "../api/auth.js?v=20261231028";
import {
  compareClassSnapshot,
  deleteClassSnapshot,
  listClassSnapshots,
  saveClassSnapshot,
} from "../api/class-history.js?v=20261231028";
import { askConfirm } from "./dialogs.js?v=20261231028";
import { runImageShare } from "./image-share.js?v=20261231028";
import {
  bannerHtml,
  cardFoot,
  currentRecord,
  historyRow,
  icon,
  isUnplayed,
  medalHtml,
  rankHtml,
} from "./song-card.js?v=20261231028";
import { sharePopClassImage } from "../images/class-targets.js?v=20261231028";
import { withCurrentBanners } from "../lib/banners.js?v=20261231028";
import { $, escapeHtml } from "../lib/dom.js?v=20261231028";
import { formatDateTime } from "../lib/format.js?v=20261231028";
import { songPopClass } from "../lib/rating.js?v=20261231028";
import { state } from "../state.js?v=20261231028";

let classHistoryRows = [];
const signed = (value, text) => (value > 0 ? `+${text}` : text);

// The banner is that of the song with the highest class at the time; the list runs from new to old.
function classHistoryRow(snapshot, index) {
  const before = classHistoryRows[index + 1],
    change = before ? Number((Number(snapshot.total) - Number(before.total)).toFixed(2)) : 0,
    best = [...(snapshot.rows || [])]
      .filter((row) => row.banner_url)
      .sort((a, b) => songPopClass(b) - songPopClass(a))[0],
    id = escapeHtml(snapshot.id),
    time = formatDateTime(snapshot.created_at);
  return historyRow({
    banner: best?.banner_url,
    topHtml: `<span>ポップンクラス</span>${change ? `<b class="${change > 0 ? "is-up" : "is-down"}">${signed(change, change.toFixed(2))}</b>` : ""}`,
    figureHtml: `<strong class="card-score">${Number(snapshot.total).toFixed(2)}</strong>`,
    note: snapshot.automatic ? "同期時に保存" : "手動で保存",
    title: time,
    openHtml: `<button class="card-open" type="button" data-class-compare="${id}" aria-label="${escapeHtml(time)} の保存を現在のポップンクラスと比較"></button>`,
    actionsHtml: `<button type="button" data-class-image="${id}" aria-label="画像を共有">${icon("images")}</button><button type="button" data-class-delete="${id}" aria-label="削除">${icon("trash")}</button>`,
  });
}
async function renderClassHistory() {
  const box = $("#classHistoryList");
  box.textContent = "読み込み中…";
  try {
    classHistoryRows = (await listClassSnapshots()).map((snapshot) => ({
      ...snapshot,
      rows: withCurrentBanners(snapshot.rows, state.scores),
    }));
    box.innerHTML = classHistoryRows.length
      ? classHistoryRows.map(classHistoryRow).join("")
      : '<p class="empty">保存履歴はありません。</p>';
  } catch (e) {
    box.textContent = `読み込みに失敗しました：${e.message || e}`;
  }
}

const isSameChart = (a, b) => (a.song_id || a.master_key) === (b.song_id || b.master_key) && a.chart === b.chart;

// The same row as in the score list: rank on top, and the saved score with its difference in place of the gauge.
function compareCard(row, rank, before, difference) {
  const current = currentRecord(row);
  return `<article class="score-card">
 ${bannerHtml(row)}
 <div class="card-record"><div class="card-record-top">${rank}</div>
 <div class="card-current">${isUnplayed(current) ? '<span class="card-no-play">NO PLAY</span>' : `${medalHtml(current)}${rankHtml(current)}<strong class="card-score">${current.score}</strong>`}</div></div>
 ${cardFoot(row, `<div class="class-compare-change"><span>${before}</span>${difference}</div>`)}
</article>`;
}

function comparedRow(row, index, oldRows) {
  const oldIndex = oldRows.findIndex((old) => isSameChart(old, row)),
    isNew = oldIndex < 0,
    moved = oldIndex - index;
  const move = isNew
    ? '<b class="is-up">NEW</b>'
    : moved > 0
      ? `<b class="is-up">↑${moved}</b>`
      : moved < 0
        ? `<b class="is-down">↓${-moved}</b>`
        : "<span>変動なし</span>";
  const difference =
    isNew || !row.delta
      ? `<b>${isNew ? "－" : "±0"}</b>`
      : `<b class="${row.delta > 0 ? "is-up" : "is-down"}">${signed(row.delta, row.delta.toLocaleString("ja-JP"))}</b>`;
  return compareCard(
    row,
    `<span><b>${index + 1}</b>位</span>${move}`,
    isNew ? "保存時は対象外" : `保存時 <b>${Number(row.previous.version_score) || 0}</b>`,
    difference,
  );
}

let compareGroup = "current";
function showCompareGroup(group) {
  compareGroup = group;
  for (const tab of document.querySelectorAll("[data-class-compare-group]")) {
    const selected = tab.dataset.classCompareGroup === group;
    tab.setAttribute("aria-selected", String(selected));
    $(`#classCompareGroup-${tab.dataset.classCompareGroup}`).hidden = !selected;
  }
}

function renderComparison(snapshot) {
  const { current, before, items, removed } = compareClassSnapshot(snapshot, state.scores),
    saved = Number(snapshot.total) || 0,
    difference = Number((current.total - saved).toFixed(2)),
    figure = (label, value) => `<span class="player-rating"><small>${label}</small><strong>${value}</strong></span>`;
  const groups = [
    ["current", "新曲枠", true],
    ["other", "旧曲枠", false],
  ].map(([key, title, isCurrent]) => {
    const inGroup = (row) => Boolean(row.version_is_current) === isCurrent,
      oldRows = before.filter(inGroup),
      rows = items.filter(inGroup),
      gone = removed.filter(inGroup);
    const html =
      (rows.map((row, index) => comparedRow(row, index, oldRows)).join("") ||
        '<div class="empty">対象曲がありません。</div>') +
      (gone.length
        ? `<h3>対象外になった曲</h3>${gone.map((row) => compareCard(row, `<span>保存時 <b>${oldRows.indexOf(row) + 1}</b>位</span>`, "保存時のスコア", "")).join("")}`
        : "");
    return { key, title, count: rows.length, html };
  });
  $("#classCompareTitle").textContent = `${formatDateTime(snapshot.created_at)} と比較`;
  $("#classCompareContent").innerHTML =
    `<div class="player-ratings class-compare-summary">${figure("保存時", saved.toFixed(2))}${figure("現在", current.total.toFixed(2))}${figure("差", signed(difference, difference.toFixed(2)))}</div>` +
    `<div class="class-tabs" role="tablist" aria-label="対象曲の枠">${groups.map(({ key, title, count }) => `<button type="button" role="tab" id="classCompareTab-${key}" aria-controls="classCompareGroup-${key}" data-class-compare-group="${key}">${title}<span>${count}曲</span></button>`).join("")}</div>` +
    groups
      .map(
        ({ key, html }) =>
          `<div class="class-compare-list" role="tabpanel" id="classCompareGroup-${key}" aria-labelledby="classCompareTab-${key}">${html}</div>`,
      )
      .join("");
  showCompareGroup("current");
}

export function initClassHistory() {
  $("#classCompareContent").addEventListener("click", (event) => {
    const group = event.target.closest("[data-class-compare-group]")?.dataset.classCompareGroup;
    if (!group || group === compareGroup) return;
    showCompareGroup(group);
    $("#classCompareDialog").scrollTop = 0;
  });
  $("#classHistoryButton").addEventListener("click", async () => {
    if (!(await currentUser())) {
      alert("ログインしてください。");
      return;
    }
    $("#menuDialog").close();
    $("#classHistoryNow").textContent = $("#totalPopClass").textContent;
    $("#classHistoryDialog").showModal();
    await renderClassHistory();
  });
  $("#saveClassSnapshotButton").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const saved = await saveClassSnapshot(state.scores);
      $("#classHistoryStatus").textContent = {
        saved: "現在のポップンクラスを保存しました。",
        same: "前回の保存から変更がないため、保存しませんでした。",
        empty: "対象曲がないため保存できません。",
      }[saved];
      if (saved === "saved") await renderClassHistory();
    } catch (e) {
      $("#classHistoryStatus").textContent = `保存に失敗しました：${e.message || e}`;
    } finally {
      button.disabled = false;
    }
  });
  $("#classHistoryList").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-class-image],button[data-class-compare],button[data-class-delete]");
    if (!button) return;
    const id = button.dataset.classImage || button.dataset.classCompare || button.dataset.classDelete,
      snapshot = classHistoryRows.find((x) => x.id === id);
    if (!snapshot) return;
    if (button.dataset.classDelete) {
      if (!(await askConfirm(`${formatDateTime(snapshot.created_at)} の履歴を削除しますか？`))) return;
      try {
        await deleteClassSnapshot(id);
        await renderClassHistory();
      } catch (e) {
        alert(e.message || e);
      }
      return;
    }
    if (button.dataset.classImage) {
      try {
        $("#classHistoryStatus").textContent = "保存時の画像を作成中…";
        await runImageShare(button, () =>
          sharePopClassImage(snapshot.rows, $("#playerName").textContent, snapshot.total),
        );
        $("#classHistoryStatus").textContent = "画像の共有・保存処理が完了しました。";
      } catch (e) {
        $("#classHistoryStatus").textContent = e.message || String(e);
      }
      return;
    }
    renderComparison(snapshot);
    $("#classHistoryDialog").close();
    $("#classCompareDialog").showModal();
  });
  $("#classCompareBack").addEventListener("click", () => {
    $("#classCompareDialog").close();
    $("#classHistoryDialog").showModal();
  });
}
