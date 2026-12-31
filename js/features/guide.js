import { bindDialog } from "./dialogs.js?v=20261231026";
import { $ } from "../lib/dom.js?v=20261231026";
import { CURRENT_VERSION } from "../version-check.js?v=20261231026";

let guideLoadPromise;
async function loadGuideDialog() {
  if ($("#guideDialog")) return $("#guideDialog");
  if (!guideLoadPromise) {
    guideLoadPromise = (async () => {
      const response = await fetch(`./partials/guide.html?v=${CURRENT_VERSION}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const template = document.createElement("template");
      template.innerHTML = await response.text();
      const dialog = template.content.querySelector("#guideDialog");
      if (!dialog) throw new Error("使い方の内容が見つかりません。");
      document.body.append(dialog);
      bindDialog(dialog);
      return dialog;
    })().catch((error) => {
      guideLoadPromise = null;
      throw error;
    });
  }
  return guideLoadPromise;
}

export function initGuide() {
  $("#guideButton").addEventListener("click", async () => {
    const button = $("#guideButton");
    button.disabled = true;
    try {
      const dialog = await loadGuideDialog();
      $("#menuDialog").close();
      dialog.showModal();
    } catch (error) {
      console.error("Guide loading failed", error);
      alert("使い方を読み込めませんでした。通信状況をご確認のうえ、もう一度お試しください。");
    } finally {
      button.disabled = false;
    }
  });
}
