import {
  approveBannerRequest,
  approveSongRequest,
  deleteFeedback,
  deleteUser,
  deleteVersion,
  exportUserScoresCsv,
  loadAdminNotices,
  loadCorrectionNoticeCounts,
  loadVersions,
  rejectBannerRequest,
  rejectSongRequest,
  updateStatus,
} from "../../api/admin.js?v=20261231028";
import { invalidateUserCache } from "../../api/users.js?v=20261231028";
import { openAdminEditor } from "./editor.js?v=20261231028";
import { renderAdmin, setAdminMasterFilters, setAdminPage, setAdminSearch, setAdminTab } from "./list.js?v=20261231028";
import { askConfirm, askText } from "../dialogs.js?v=20261231028";
import { $, debounce, escapeHtml } from "../../lib/dom.js?v=20261231028";
import { refreshGameVersions } from "../../session.js?v=20261231028";
import { state } from "../../state.js?v=20261231028";

export async function populateAdminMasterFilters() {
  const select = $("#adminVersionFilter"),
    current = select.value,
    versions = await loadVersions();
  select.innerHTML =
    '<option value="ALL">全カテゴリ</option><option value="UNSET">未設定</option>' +
    versions.map((x) => `<option value="${escapeHtml(x.id)}">${escapeHtml(x.name)}</option>`).join("");
  select.value = [...select.options].some((x) => x.value === current) ? current : "ALL";
}

export async function refreshAdminNotices() {
  if (!state.isAdmin) return;
  const [notices, corrections] = await Promise.all([
      loadAdminNotices(),
      loadCorrectionNoticeCounts().catch((error) => {
        console.warn("修正依頼の件数を取得できませんでした", error);
        return { pending: 0 };
      }),
    ]),
    counts = { ...notices, corrections: corrections.pending };
  for (const badge of document.querySelectorAll("[data-admin-count]")) {
    const count = Number(counts[badge.dataset.adminCount]) || 0;
    badge.textContent = String(count);
    badge.hidden = !count;
    badge.setAttribute("aria-label", `未対応 ${count}件`);
  }
}

export function initAdmin() {
  for (const button of document.querySelectorAll("[data-admin-tab]"))
    button.addEventListener("click", () => {
      button.scrollIntoView({ block: "nearest", inline: "center" });
      setAdminTab(button.dataset.adminTab);
    });
  $("#adminSearch").addEventListener(
    "input",
    debounce((event) => setAdminSearch(event.target.value), 300),
  );
  for (const selector of ["#adminLevelFilter", "#adminVersionFilter", "#adminChartFilter", "#adminBannerFilter"])
    $(selector).addEventListener("change", () =>
      setAdminMasterFilters({
        level: $("#adminLevelFilter").value,
        version: $("#adminVersionFilter").value,
        chart: $("#adminChartFilter").value,
        banner: $("#adminBannerFilter").value,
      }),
    );
  $("#adminContent").addEventListener("click", async (event) => {
    const song = event.target.closest("[data-edit-song]"),
      version = event.target.closest("[data-edit-version]"),
      removeVersion = event.target.closest("[data-delete-version]"),
      approve = event.target.closest("[data-approve-request]"),
      rejectRequest = event.target.closest("[data-reject-request]"),
      approveBanner = event.target.closest("[data-approve-banner]"),
      rejectBanner = event.target.closest("[data-reject-banner]"),
      status = event.target.closest("[data-status-id]"),
      reply = event.target.closest("[data-reply-id]"),
      exportUser = event.target.closest("[data-export-user]"),
      remove = event.target.closest("[data-delete-user]"),
      removeFeedback = event.target.closest("[data-delete-feedback]");
    try {
      if (song) await openAdminEditor("song", JSON.parse(decodeURIComponent(song.dataset.editSong)));
      if (version) await openAdminEditor("version", JSON.parse(decodeURIComponent(version.dataset.editVersion)));
      if (
        removeVersion &&
        (await askConfirm(
          `${decodeURIComponent(removeVersion.dataset.versionName)} を削除しますか？\nこのバージョンが設定されている曲は「カテゴリ：未設定」になります。`,
        ))
      ) {
        await deleteVersion(removeVersion.dataset.deleteVersion);
        state.scoreDataDirty = true;
        state.gameVersions = [];
        await renderAdmin();
        await populateAdminMasterFilters();
        await refreshGameVersions(true);
        alert("バージョンを削除しました。");
      }
      if (approve) {
        let level = null;
        if (approve.dataset.requestLevel === "0") {
          const text = await askText("公式サイトから難易度を取得できていません。難易度（1～50）を入力してください。");
          if (text === null) return;
          level = Number(text.normalize("NFKC").trim());
          if (!Number.isInteger(level) || level < 1 || level > 50) {
            alert("難易度は1～50の数字で入力してください。");
            return;
          }
        }
        approve.disabled = true;
        const count = await approveSongRequest(approve.dataset.approveRequest, level);
        state.scoreDataDirty = true;
        invalidateUserCache();
        await renderAdmin();
        await refreshAdminNotices();
        alert(`曲マスターへ反映しました。${count ? `承認待ちだった${count}件のスコアを登録しました。` : ""}`);
      }
      if (
        rejectRequest &&
        (await askConfirm("この依頼を却下しますか？\n同じ内容の依頼もまとめて却下します。スコアは登録されません。"))
      ) {
        await rejectSongRequest(rejectRequest.dataset.rejectRequest);
        await renderAdmin();
        await refreshAdminNotices();
      }
      if (approveBanner) {
        await approveBannerRequest(
          approveBanner.dataset.approveBanner,
          decodeURIComponent(approveBanner.dataset.bannerPath),
        );
        await renderAdmin();
        await refreshAdminNotices();
        alert("バナーを曲データへ反映しました。");
      }
      if (rejectBanner && (await askConfirm("このバナー依頼を却下しますか？"))) {
        await rejectBannerRequest(rejectBanner.dataset.rejectBanner);
        await renderAdmin();
        await refreshAdminNotices();
      }
      if (status) {
        await updateStatus(status.dataset.statusTable, status.dataset.statusId, status.dataset.status);
        await renderAdmin();
        await refreshAdminNotices();
      }
      if (reply) {
        const message = await askText("ユーザーへの返信を入力してください。");
        if (message !== null && message.trim()) {
          await updateStatus("feedback_reports", reply.dataset.replyId, "answered", message.trim());
          await renderAdmin();
          await refreshAdminNotices();
        }
      }
      if (removeFeedback && (await askConfirm("この要望・不具合を削除しますか？"))) {
        await deleteFeedback(removeFeedback.dataset.deleteFeedback);
        await renderAdmin();
        await refreshAdminNotices();
        alert("削除しました。");
      }
      if (exportUser) {
        const name = decodeURIComponent(exportUser.dataset.userName),
          count = await exportUserScoresCsv(exportUser.dataset.exportUser, name);
        if (!count) alert("このユーザーには登録データがありません。");
      }
      if (
        remove &&
        (await askConfirm(
          `${decodeURIComponent(remove.dataset.userName)} を削除しますか？\nスコアなど、このユーザーのデータも削除されます。`,
        ))
      ) {
        await deleteUser(remove.dataset.deleteUser);
        invalidateUserCache();
        await renderAdmin();
        alert("ユーザーを削除しました。");
      }
    } catch (error) {
      alert(error.message || error);
    }
  });
  $("#adminContent").addEventListener("click", (event) => {
    const button = event.target.closest("[data-admin-page]");
    if (button && !button.disabled) setAdminPage(button.dataset.adminPage);
  });
  $("#adminContent").addEventListener("change", (event) => {
    if (event.target.matches("[data-admin-page-select]")) setAdminPage(event.target.value);
  });
}
