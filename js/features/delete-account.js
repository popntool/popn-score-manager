// Account deletion, opened from the account page.
import { deleteMyAccount, forgetSession } from "../api/auth.js?v=20261231030";
import { deleteUserCache } from "../api/catalog-cache.js?v=20261231030";
import { invalidateUserCache } from "../api/users.js?v=20261231030";
import { $ } from "../lib/dom.js?v=20261231030";
import { refreshAuth } from "../session.js?v=20261231030";
import { state } from "../state.js?v=20261231030";

export function initDeleteAccount() {
  const dialog = $("#deleteAccountDialog"),
    form = $("#deleteAccountForm"),
    submit = $("#deleteAccountSubmit"),
    back = $("#deleteAccountBack"),
    errorBox = form.querySelector(".error");
  let deleting = false;

  $("#deleteAccountOpen").addEventListener("click", () => {
    if (state.isAdmin) {
      alert("管理者のアカウントは、ここでは削除できません。");
      return;
    }
    form.reset();
    errorBox.textContent = "";
    $("#deleteAccountName").textContent = $("#playerName").textContent;
    $("#myPageDialog").close();
    dialog.showModal();
    dialog.scrollTop = 0;
  });
  back.addEventListener("click", () => {
    dialog.close();
    form.reset();
    $("#myPageDialog").showModal();
  });
  // The screen stays until the server has answered.
  dialog.addEventListener("cancel", (event) => {
    if (deleting) event.preventDefault();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (deleting) return;
    const userId = state.myUserId;
    deleting = submit.disabled = back.disabled = true;
    submit.textContent = "削除しています…";
    errorBox.textContent = "";
    try {
      await deleteMyAccount(String(new FormData(form).get("password") || ""));
    } catch (error) {
      errorBox.textContent = /failed to fetch|load failed|network/i.test(error?.message || "")
        ? "通信できませんでした。通信状況を確認して、もう一度お試しください。"
        : error?.message || String(error);
      return;
    } finally {
      deleting = submit.disabled = back.disabled = false;
      submit.textContent = "アカウントを削除する";
    }
    // The account is gone. Problems on this device must not look like a failed deletion.
    form.reset();
    dialog.close();
    try {
      await deleteUserCache(userId);
    } catch (error) {
      console.warn("Local score cache was not removed", error);
    }
    try {
      await forgetSession();
      invalidateUserCache();
      await refreshAuth();
      window.scrollTo(0, 0);
      alert("アカウントを削除しました。ご利用ありがとうございました。");
    } catch (error) {
      console.warn("Sign-out after deletion failed", error);
      location.reload();
    }
  });
}
