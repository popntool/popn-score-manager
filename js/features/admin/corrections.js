import { decideSyncCorrection } from "../../api/admin.js?v=20270101002";
import { invalidateUserCache } from "../../api/users.js?v=20270101002";
import { refreshAdminNotices } from "./index.js?v=20270101002";
import { renderAdmin } from "./list.js?v=20270101002";
import { askConfirm } from "../dialogs.js?v=20270101002";
import { $ } from "../../lib/dom.js?v=20270101002";
import { state } from "../../state.js?v=20270101002";

// Correction requests: approve/reject one, or every checked row.
function correctionField(attribute, id) {
  return [...document.querySelectorAll(`#adminContent [${attribute}]`)].find((el) => el.getAttribute(attribute) === id);
}

async function decideCorrections(ids, decision) {
  let done = 0;
  const failed = [];
  for (const id of ids) {
    const songId = correctionField("data-correction-song", id)?.value || "";
    if (decision === "approved" && !songId) {
      failed.push("対象曲が選ばれていません。");
      continue;
    }
    try {
      await decideSyncCorrection(id, decision, decision === "approved" ? songId : null);
      done++;
    } catch (error) {
      failed.push(error.message || String(error));
    }
  }
  if (done && decision === "approved") {
    invalidateUserCache();
    state.scoreDataDirty = true;
  }
  await renderAdmin();
  await refreshAdminNotices();
  alert(
    `${done}件を${decision === "approved" ? "承認" : "「別の曲」と"}しました。${decision === "rejected" ? "追加するかどうかは「登録依頼」で判断してください。" : ""}${failed.length ? `\n処理できなかった依頼：${failed.length}件\n${[...new Set(failed)].join("\n")}` : ""}`,
  );
}

export function initAdminCorrections() {
  $("#adminContent").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-correction-decision]");
    if (!button || button.disabled) return;
    const decision = button.dataset.correctionDecision,
      id = button.dataset.correctionId;
    if (decision === "approved" && !correctionField("data-correction-song", id)?.value) {
      alert("登録マスターを選択してください。");
      return;
    }
    if (
      !(await askConfirm(
        decision === "approved"
          ? "公式サイトのジャンル名を曲マスターへ反映しますか？"
          : "登録済みの曲とは別の曲として扱いますか？\n曲の追加は「登録依頼」で承認できます。",
      ))
    )
      return;
    button.disabled = true;
    await decideCorrections([id], decision);
  });
  $("#adminCorrectionControls").addEventListener("click", async (event) => {
    const select = event.target.closest("[data-correction-select]"),
      batch = event.target.closest("[data-correction-batch]"),
      boxes = [...document.querySelectorAll("#adminContent [data-correction-check]:not(:disabled)")];
    if (select) {
      for (const box of boxes) box.checked = select.dataset.correctionSelect === "all";
      return;
    }
    if (!batch) return;
    const ids = boxes.filter((box) => box.checked).map((box) => box.dataset.correctionCheck),
      decision = batch.dataset.correctionBatch;
    if (!ids.length) {
      alert("修正依頼を選択してください。");
      return;
    }
    if (!(await askConfirm(`選択した${ids.length}件を${decision === "approved" ? "承認" : "「別の曲」と"}しますか？`)))
      return;
    batch.disabled = true;
    try {
      await decideCorrections(ids, decision);
    } finally {
      batch.disabled = false;
    }
  });
}
