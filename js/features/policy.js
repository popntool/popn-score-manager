// Terms of use and privacy policy. Opened from the menu, and by guests from the introduction and the registration form.
import { bindDialog } from "./dialogs.js?v=20270101001";
import { $ } from "../lib/dom.js?v=20270101001";
import { CURRENT_VERSION } from "../version-check.js?v=20270101001";

let loading;
function loadPolicyDialogs() {
  loading ??= (async () => {
    const response = await fetch(`./partials/policy.html?v=${CURRENT_VERSION}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const template = document.createElement("template");
    template.innerHTML = await response.text();
    for (const dialog of template.content.querySelectorAll("dialog")) {
      document.body.append(dialog);
      bindDialog(dialog);
    }
  })().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

export function initPolicy() {
  for (const button of document.querySelectorAll("[data-open-policy]")) {
    // Guests can see their buttons before this module is ready, so the HTML disables them.
    button.disabled = false;
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await loadPolicyDialogs();
        const dialog = $(`#${button.dataset.openPolicy}`),
          fromMenu = $("#menuDialog").open;
        dialog.dataset.openedFrom = fromMenu ? "menu" : "page";
        if (fromMenu) $("#menuDialog").close();
        dialog.showModal();
        dialog.scrollTop = 0;
      } catch (error) {
        console.error("Policy loading failed", error);
        alert("内容を読み込めませんでした。通信状況をご確認のうえ、もう一度お試しください。");
      } finally {
        button.disabled = false;
      }
    });
  }
}
