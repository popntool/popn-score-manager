import { login, logout, register } from "../api/auth.js?v=20261231023";
import { invalidateUserCache } from "../api/users.js?v=20261231023";
import { authMode, resetGuestScreens, setAuthMode } from "./guest-screens.js?v=20261231023";
import { $ } from "../lib/dom.js?v=20261231023";
import { refreshAuth } from "../session.js?v=20261231023";

export function initAuthGate() {
  // Disabled in the HTML: the form can be on screen before this module is ready.
  $("#authGateForm button[type=submit]").disabled = false;
  $("#authGateForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget,
      form = new FormData(formElement),
      submit = formElement.querySelector("button[type=submit]"),
      password = String(form.get("password") || "");
    $("#authGateError").textContent = "";
    submit.disabled = true;
    try {
      if (authMode === "login") await login(form.get("username"), password);
      else {
        if (password.length < 8) throw new Error("パスワードは8文字以上で入力してください。");
        if (password !== String(form.get("password_confirm") || ""))
          throw new Error("確認用パスワードが一致しません。");
        await register(form.get("username"), password);
      }
      formElement.reset();
      setAuthMode("login");
      // The app replaces this form once the scores are loaded.
      submit.textContent = "スコアを読み込んでいます…";
      await refreshAuth();
      // Signing out later starts from the introduction again.
      resetGuestScreens();
      window.scrollTo(0, 0);
    } catch (error) {
      $("#authGateError").textContent = error.message || error;
    } finally {
      submit.disabled = false;
      submit.textContent = authMode === "login" ? "ログイン" : "新規登録";
    }
  });
  $("#logoutButton").addEventListener("click", async () => {
    $("#myPageDialog").close();
    await logout();
    invalidateUserCache();
    await refreshAuth();
    window.scrollTo(0, 0);
  });
}
