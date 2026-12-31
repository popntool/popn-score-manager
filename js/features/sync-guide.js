import { $ } from "../lib/dom.js?v=20261231008";

function openSyncDialog(from) {
  const dialog = $("#syncDialog");
  dialog.dataset.openedFrom = from;
  renderSyncBrowserGuide();
  if ($("#menuDialog").open) $("#menuDialog").close();
  dialog.showModal();
  $("#syncManualCopy").hidden = true;
  syncCodeReady();
}

// The code must already be loaded when the user taps Copy: awaiting fetch may lose
// the browser's transient clipboard permission, particularly on mobile Safari.
let syncBookmarklet = "",
  syncBookmarkletRequest = null;

function prepareSyncBookmarklet() {
  if (syncBookmarklet) return Promise.resolve(syncBookmarklet);
  if (!syncBookmarkletRequest) {
    syncBookmarkletRequest = fetch("./tools/popn-score-sync.txt", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("同期用コードを読み込めませんでした。");
        const text = (await response.text()).trim();
        if (!text.startsWith("javascript:")) throw new Error("同期用コードが不正です。");
        syncBookmarklet = text;
        return text;
      })
      .catch((error) => {
        syncBookmarkletRequest = null;
        throw error;
      });
  }
  return syncBookmarkletRequest;
}

function selectAndCopySyncCode(text) {
  // A modal dialog makes elements appended to document.body unselectable on some browsers.
  const dialog = $("#syncDialog"),
    area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.setAttribute("aria-label", "同期用コード");
  Object.assign(area.style, {
    position: "absolute",
    top: "0",
    left: "0",
    width: "2px",
    height: "2px",
    opacity: "0.01",
    fontSize: "16px",
  });
  dialog.querySelector("form").append(area);
  let copied = false;
  try {
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    copied = document.execCommand("copy");
  } catch (error) {
    console.debug("Legacy clipboard copy unavailable", error);
  } finally {
    area.remove();
  }
  return copied;
}

function showSyncManualCopy(text) {
  const fallback = $("#syncManualCopy"),
    area = $("#syncManualCode"),
    status = $("#syncDialog .sync-status");
  area.value = text;
  fallback.hidden = false;
  status.textContent = "自動コピーができませんでした。下のコードを選択してコピーしてください。";
}

function detectSyncBrowser() {
  const ua = navigator.userAgent || "";
  if (/CriOS\//.test(ua) || (/Chrome\//.test(ua) && !/(?:Edg|OPR|Opera|SamsungBrowser)\//.test(ua))) return "chrome";
  if (/Safari\//.test(ua) && !/(?:CriOS|Chrome|Chromium|Edg|OPR|Opera|FxiOS|Firefox)\//.test(ua)) return "safari";
  return "other";
}

function renderSyncBrowserGuide() {
  const browser = detectSyncBrowser(),
    badge = $("#syncBrowserBadge"),
    link = $("#syncOfficialLink"),
    step4 = $("#syncStep4");
  const set = (id, text) => {
    $(id).textContent = text;
  };
  const step2Action = $("#syncStep2Action"),
    step4Action = $("#syncStep4Action");
  badge.hidden = browser === "other";
  badge.textContent = browser === "safari" ? "Safari" : browser === "chrome" ? "Chrome" : "";
  step4.hidden = browser === "other";
  if (browser === "safari") {
    set("#syncStep1Title", "同期コードをコピー");
    set("#syncStep1Text", "「コードをコピー」を押して、同期用コードをコピーします。");
    set("#syncStep2Title", "このページをブックマーク");
    set("#syncStep2Text", "Safariの共有ボタンから「ブックマークに追加」を選択し、このページを保存します。");
    set("#syncStep3Title", "ブックマークを編集");
    set(
      "#syncStep3Text",
      "ブックマーク名は「同期用ブックマーク」など自由に設定できます。URLをすべて削除し、手順1でコピーしたコードを貼り付けます。",
    );
    set("#syncStep4Title", "同期する");
    set(
      "#syncStep4Text",
      "公式サイトを開いたまま、作成した同期用ブックマークを実行します。完了後、このサイトへ戻ると自動保存されます。",
    );
    step4Action.append(link);
  } else if (browser === "chrome") {
    set("#syncStep1Title", "同期コードをコピー");
    set("#syncStep1Text", "「コードをコピー」を押して、同期用コードをコピーします。");
    set("#syncStep2Title", "このページをブックマーク");
    set("#syncStep2Text", "Chromeのメニューから「ブックマーク」を選択し、このページを保存します。");
    set("#syncStep3Title", "ブックマークを編集");
    set(
      "#syncStep3Text",
      "ブックマーク名は「同期用ブックマーク」など自由に設定できます。URLをすべて削除し、手順1でコピーしたコードを貼り付けます。",
    );
    set("#syncStep4Title", "同期する");
    set(
      "#syncStep4Text",
      "公式サイトを開き、アドレスバーにブックマーク名を入力して、表示された候補から作成した同期用ブックマークを選択します。完了後、このサイトへ戻ると自動保存されます。",
    );
    step4Action.append(link);
  } else {
    set("#syncStep1Title", "同期用ブックマークの作成");
    set(
      "#syncStep1Text",
      "「コードをコピー」を押し、このページをブックマークしてURL欄をコピーしたコードに置き換えます。",
    );
    set("#syncStep2Title", "e-amusementを開く");
    set("#syncStep2Text", "公式サイトへログインした状態で曲データページを開きます。");
    set("#syncStep3Title", "自動取得・登録");
    set(
      "#syncStep3Text",
      "公式サイト上で作成した同期用ブックマークを実行します。完了後、このサイトへ戻ると自動保存されます。",
    );
    step2Action.append(link);
  }
}

const syncCopyButton = $("#copySyncButton");
function syncCodeReady() {
  const status = $("#syncDialog .sync-status");
  syncCopyButton.disabled = true;
  status.textContent = "同期用コードを準備しています…";
  return prepareSyncBookmarklet()
    .then(() => {
      syncCopyButton.disabled = false;
      status.textContent = "コードをコピーできます。";
    })
    .catch((error) => {
      syncCopyButton.disabled = false;
      status.textContent = `コードの準備に失敗しました：${error.message || error}。もう一度お試しください。`;
    });
}

export function initSyncGuide() {
  $("#syncHelpButton").addEventListener("click", () => openSyncDialog("menu"));
  for (const id of ["#scoreSyncButton", "#scoreStartSyncButton"])
    $(id).addEventListener("click", () => openSyncDialog("page"));
  // Preload once; do not fetch between the user's tap and the clipboard operation.
  prepareSyncBookmarklet().catch(() => {});
  syncCopyButton.addEventListener("click", () => {
    if (!syncBookmarklet) {
      syncCodeReady();
      return;
    }
    const status = $("#syncDialog .sync-status");
    $("#syncManualCopy").hidden = true;
    if (selectAndCopySyncCode(syncBookmarklet)) {
      status.textContent = "コードをコピーしました。ブックマークのURL欄へ貼り付けてください。";
      return;
    }
    if (navigator.clipboard?.writeText) {
      // Call writeText in the same tap handler, before any await.
      try {
        navigator.clipboard
          .writeText(syncBookmarklet)
          .then(() => {
            status.textContent = "コードをコピーしました。ブックマークのURL欄へ貼り付けてください。";
          })
          .catch(() => showSyncManualCopy(syncBookmarklet));
      } catch {
        showSyncManualCopy(syncBookmarklet);
      }
    } else showSyncManualCopy(syncBookmarklet);
  });
  $("#selectSyncCodeButton").addEventListener("click", () => {
    const area = $("#syncManualCode");
    area.focus();
    area.select();
    area.setSelectionRange(0, area.value.length);
  });
}
