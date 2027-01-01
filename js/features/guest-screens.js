// The two screens before login: the introduction and the login/registration form.
// bootstrap.js starts this before the rest of the app, so it must not import anything that needs Supabase.
import { $ } from "../lib/dom.js?v=20270101005";

export let authMode = "login";
export function setAuthMode(mode) {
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
  $("#authGatePolicyNotice").hidden = loginMode;
  confirmInput.required = !loginMode;
  if (loginMode) confirmInput.value = "";
  $("#authGateError").textContent = "";
}

// Guests see the introduction first; the form is a screen of its own with a history entry.
const FORM_STATE = "psmAuthForm";
let introScroll = 0;

function showScreen() {
  const mode = history.state?.[FORM_STATE],
    wasForm = !$("#authGate").hidden;
  $("#authGate").hidden = !mode;
  $("#siteIntro").hidden = Boolean(mode);
  // Closing a dialog over the form also ends up here; keep the tab the person chose.
  if (mode && !wasForm) setAuthMode(mode);
  else if (!mode && wasForm && document.body.classList.contains("auth-guest")) window.scrollTo(0, introScroll);
}

function openForm(mode) {
  introScroll = window.scrollY;
  history.pushState({ [FORM_STATE]: mode }, "");
  showScreen();
  window.scrollTo(0, 0);
  // A focused field would open the keyboard over the form on phones.
  const target = matchMedia("(hover: hover)").matches ? "#authGateForm input[name=username]" : "#authGateTitle";
  $(target).focus({ preventScroll: true });
}

// After a login: signing out later starts from the introduction again.
export function resetGuestScreens() {
  history.replaceState(null, "");
  introScroll = 0;
  showScreen();
}

export function initGuestScreens() {
  $("#gateLoginTab").addEventListener("click", () => setAuthMode("login"));
  $("#gateRegisterTab").addEventListener("click", () => setAuthMode("register"));
  for (const button of document.querySelectorAll("[data-auth-open]"))
    button.addEventListener("click", () => openForm(button.dataset.authOpen));
  // Going back through the history makes the browser's own back button do the same.
  $("#authGateBack").addEventListener("click", () => history.back());
  window.addEventListener("popstate", showScreen);
  showScreen();
}
