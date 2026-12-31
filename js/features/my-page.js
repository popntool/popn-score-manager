import { changePassword, changeUsername, currentUser, loadMyProfile } from "../api/auth.js?v=20261231016";
import { invalidateUserCache } from "../api/users.js?v=20261231016";
import { $ } from "../lib/dom.js?v=20261231016";
import { state } from "../state.js?v=20261231016";

export function initMyPage() {
  $("#myPageButton").addEventListener("click", async () => {
    const user = await currentUser();
    if (!user) {
      alert("マイページを利用するにはログインしてください。");
      return;
    }
    const profile = await loadMyProfile(state.myUserId);
    $("#newUsernameInput").value = profile.username;
    $("#poptomoIdInput").value = profile.poptomo_id || "";
    $("#poptomoPublicInput").checked = Boolean(profile.poptomo_public);
    $("#menuDialog").close();
    $("#myPageDialog").showModal();
  });
  $("#usernameForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorBox = event.currentTarget.querySelector(".error");
    try {
      const name = await changeUsername(new FormData(event.currentTarget).get("username"));
      invalidateUserCache();
      $("#playerName").textContent = name;
      errorBox.textContent = "";
      alert("ユーザー名を変更しました。次回から新しいユーザー名でログインしてください。");
    } catch (error) {
      errorBox.textContent = error.message || error;
    }
  });
  $("#passwordForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget),
      password = String(form.get("password") || ""),
      confirm = String(form.get("password_confirm") || ""),
      errorBox = event.currentTarget.querySelector(".error");
    if (password !== confirm) {
      errorBox.textContent = "確認用パスワードが一致しません。";
      return;
    }
    try {
      await changePassword(password);
      event.currentTarget.reset();
      errorBox.textContent = "";
      alert("パスワードを変更しました。");
    } catch (error) {
      errorBox.textContent = error.message || error;
    }
  });
}
