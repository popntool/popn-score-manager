import { login, logout, register } from "../api/auth.js?v=20261231020";
import { invalidateUserCache } from "../api/users.js?v=20261231020";
import { $ } from "../lib/dom.js?v=20261231020";
import { refreshAuth } from "../session.js?v=20261231020";

let authMode = "login";
function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";
  const loginMode = authMode === "login",
    password = $("#authGateForm input[name=password]"),
    confirmRow = $("#authGatePasswordConfirmRow"),
    confirmInput = $("#authGateForm input[name=password_confirm]"),
    notice = $("#authGatePasswordNotice");
  $("#gateLoginTab").classList.toggle("active", loginMode);
  $("#gateRegisterTab").classList.toggle("active", !loginMode);
  $("#gateLoginTab").setAttribute("aria-selected", String(loginMode));
  $("#gateRegisterTab").setAttribute("aria-selected", String(!loginMode));
  $("#authGateTitle").textContent = loginMode ? "ログイン" : "新規登録";
  $("#authGateForm button[type=submit]").textContent = loginMode ? "ログイン" : "新規登録";
  password.autocomplete = loginMode ? "current-password" : "new-password";
  password.minLength = loginMode ? 6 : 8;
  password.placeholder = loginMode ? "パスワードを入力" : "8文字以上で設定";
  confirmRow.hidden = loginMode;
  notice.hidden = loginMode;
  $("#authGateUsernameNotice").hidden = loginMode;
  confirmInput.required = !loginMode;
  if (loginMode) confirmInput.value = "";
  $("#authGateError").textContent = "";
}

export function initAuthGate() {
  $("#gateLoginTab").addEventListener("click", () => setAuthMode("login"));
  $("#gateRegisterTab").addEventListener("click", () => setAuthMode("register"));
  $("#siteIntroRegister").addEventListener("click", () => {
    setAuthMode("register");
    window.scrollTo(0, 0);
    $("#authGateForm input[name=username]").focus({ preventScroll: true });
  });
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
      // The introduction can leave the page scrolled down.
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
  });
}
