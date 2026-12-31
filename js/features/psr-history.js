import { currentUser } from "../api/auth.js?v=20261231007";
import {
  comparePsrSnapshot,
  deletePsrSnapshot,
  listPsrSnapshots,
  savePsrSnapshot,
} from "../api/psr-history.js?v=20261231007";
import { askConfirm } from "./dialogs.js?v=20261231007";
import { runImageShare } from "./image-share.js?v=20261231007";
import { sharePopClassImage } from "../images/psr.js?v=20261231007";
import { $, escapeHtml } from "../lib/dom.js?v=20261231007";
import { formatDateTime } from "../lib/format.js?v=20261231007";
import { state } from "../state.js?v=20261231007";

let psrHistoryRows = [];
async function renderPsrHistory() {
  const box = $("#psrHistoryList");
  box.textContent = "読み込み中…";
  try {
    psrHistoryRows = await listPsrSnapshots();
    box.innerHTML = psrHistoryRows.length
      ? psrHistoryRows
          .map(
            (x) =>
              `<article class="psr-history-item"><div><time>${escapeHtml(formatDateTime(x.created_at))}</time><strong>PSR ${Number(x.total).toFixed(2)}</strong>${x.automatic ? "<small>同期時に保存</small>" : ""}</div><div class="psr-history-actions"><button type="button" data-psr-image="${x.id}">画像</button><button type="button" data-psr-compare="${x.id}">比較</button><button type="button" data-psr-delete="${x.id}">削除</button></div></article>`,
          )
          .join("")
      : '<p class="empty">保存履歴はありません。</p>';
  } catch (e) {
    box.textContent = `読み込みに失敗しました：${e.message || e}`;
  }
}

export function initPsrHistory() {
  $("#psrHistoryButton").addEventListener("click", async () => {
    if (!(await currentUser())) {
      alert("ログインしてください。");
      return;
    }
    $("#menuDialog").close();
    $("#psrHistoryDialog").showModal();
    await renderPsrHistory();
  });
  $("#savePsrSnapshotButton").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const saved = await savePsrSnapshot(state.scores, state.officialPopnClass);
      $("#psrHistoryStatus").textContent = saved ? "現在のPSRを保存しました。" : "対象曲がないため保存できません。";
      await renderPsrHistory();
    } catch (e) {
      $("#psrHistoryStatus").textContent = `保存に失敗しました：${e.message || e}`;
    } finally {
      button.disabled = false;
    }
  });
  $("#psrHistoryList").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-psr-image],button[data-psr-compare],button[data-psr-delete]");
    if (!button) return;
    const id = button.dataset.psrImage || button.dataset.psrCompare || button.dataset.psrDelete,
      snapshot = psrHistoryRows.find((x) => x.id === id);
    if (!snapshot) return;
    if (button.dataset.psrDelete) {
      if (!(await askConfirm(`${formatDateTime(snapshot.created_at)} の履歴を削除しますか？`))) return;
      try {
        await deletePsrSnapshot(id);
        await renderPsrHistory();
      } catch (e) {
        alert(e.message || e);
      }
      return;
    }
    if (button.dataset.psrImage) {
      try {
        $("#psrHistoryStatus").textContent = "保存時の画像を作成中…";
        await runImageShare(button, () =>
          sharePopClassImage(snapshot.rows, $("#playerName").textContent, snapshot.official_popn_class),
        );
        $("#psrHistoryStatus").textContent = "画像の共有・保存処理が完了しました。";
      } catch (e) {
        $("#psrHistoryStatus").textContent = e.message || String(e);
      }
      return;
    }
    const comparison = comparePsrSnapshot(snapshot, state.scores);
    $("#psrCompareTitle").textContent = `${formatDateTime(snapshot.created_at)} と現在を比較`;
    const sign = (n) => (n > 0 ? `+${n.toLocaleString("ja-JP")}` : n.toLocaleString("ja-JP"));
    $("#psrCompareContent").innerHTML =
      `<p class="psr-compare-total">保存時 PSR ${Number(snapshot.total).toFixed(2)} → 現在 ${comparison.current.total.toFixed(2)}</p><p class="psr-history-help">↑ 順位上昇　↓ 順位下降　new 新規対象曲。順位は新曲枠・旧曲枠をそれぞれ比較します。</p>` +
      comparison.items
        .map((r) => {
          const isCurrent = r.version_is_current;
          const oldGroup = (snapshot.rows || []).filter((x) => Boolean(x.version_is_current) === Boolean(isCurrent));
          const newGroup = comparison.current.rows.filter((x) => Boolean(x.version_is_current) === Boolean(isCurrent));
          const oldPos = oldGroup.findIndex(
            (x) => (x.song_id || x.master_key) === (r.song_id || r.master_key) && x.chart === r.chart,
          );
          const newPos = newGroup.findIndex(
            (x) => (x.song_id || x.master_key) === (r.song_id || r.master_key) && x.chart === r.chart,
          );
          const movement = oldPos < 0 ? "new" : oldPos > newPos ? "↑" : oldPos < newPos ? "↓" : "→";
          return `<article class="psr-compare-row"><span class="psr-compare-rank">${isCurrent ? "新" : "旧"} ${newPos + 1}位 <b>${movement}</b></span><span class="psr-compare-name">${escapeHtml(r.title)} <small>${escapeHtml(r.chart)} Lv.${Number(r.level)}</small></span><span class="psr-compare-score">${r.previous ? `${Number(r.previous.version_score || 0).toLocaleString("ja-JP")} → ` : "new → "}${Number(r.version_score || 0).toLocaleString("ja-JP")}<small>${r.delta === null ? "新規" : sign(r.delta)}</small></span></article>`;
        })
        .join("") +
      (comparison.removed.length
        ? `<h3>対象外になった曲</h3>` +
          comparison.removed
            .map(
              (r) =>
                `<p>${escapeHtml(r.title)} / ${escapeHtml(r.chart)}（保存時 ${Number(r.version_score || 0).toLocaleString("ja-JP")}）</p>`,
            )
            .join("")
        : "");
    $("#psrHistoryDialog").close();
    $("#psrCompareDialog").showModal();
  });
  $("#psrCompareBack").addEventListener("click", () => {
    $("#psrCompareDialog").close();
    $("#psrHistoryDialog").showModal();
  });
}
