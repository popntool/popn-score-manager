import { fillBannerStrip } from "./random-banners.js?v=20270101004";
import { $ } from "../lib/dom.js?v=20270101004";

let lockedScroll = 0;
export function lockPageScroll(scrollY) {
  if (document.body.classList.contains("modal-open")) return;
  lockedScroll = scrollY;
  document.body.classList.add("modal-open");
  document.body.style.top = `-${scrollY}px`;
}

function syncDialogLock() {
  const open = Boolean(document.querySelector("dialog[open]")),
    locked = document.body.classList.contains("modal-open");
  if (open && !locked) {
    lockPageScroll(window.scrollY);
  } else if (!open && locked) {
    document.body.classList.remove("modal-open");
    document.body.style.top = "";
    window.scrollTo(0, lockedScroll);
  }
}

// Every full screen gets two song banners below its header, other ones each time it opens.
// The song screens and the share screen show banners of their own there.
function addBannerStrip(dialog) {
  const header = dialog.querySelector(".account-dialog-header");
  if (!header || dialog.matches("#songDetailDialog, #manualDialog, #imageShareDialog")) return null;
  const strip = document.createElement("div");
  strip.className = "banner-strip";
  strip.setAttribute("aria-hidden", "true");
  header.after(strip);
  return strip;
}

export function bindDialog(dialog) {
  dialog.addEventListener("close", () => queueMicrotask(syncDialogLock));
  const strip = addBannerStrip(dialog);
  new MutationObserver(() => {
    if (dialog.open && strip) fillBannerStrip(strip);
    syncDialogLock();
  }).observe(dialog, { attributes: true, attributeFilter: ["open"] });
  dialog
    .querySelectorAll("[data-dialog-close]")
    .forEach((button) => button.addEventListener("click", () => dialog.close()));
  dialog.querySelectorAll("[data-menu-back]").forEach((button) =>
    button.addEventListener("click", () => {
      const direct = dialog.dataset.openedFrom === "page";
      if (dialog.open) dialog.close();
      if (!direct) queueMicrotask(openMenu);
    }),
  );
}

function showNotice(message) {
  const dialog = $("#noticeDialog");
  $("#noticeMessage").textContent = String(message ?? "");
  if (dialog.open) dialog.close();
  dialog.showModal();
}

export function askConfirm(message) {
  const dialog = $("#confirmDialog");
  $("#confirmMessage").textContent = String(message ?? "");
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
    dialog.showModal();
  });
}

export function askText(message) {
  const dialog = $("#promptDialog"),
    input = $("#promptInput");
  $("#promptLabel").textContent = String(message ?? "");
  input.value = "";
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok" ? input.value : null), { once: true });
    dialog.showModal();
    queueMicrotask(() => input.focus());
  });
}

function openMenu() {
  $("#menuPlayerName").textContent = $("#playerName").textContent;
  $("#menuPlayerClass").textContent = $("#totalPopClass").textContent;
  $("#menuDialog").showModal();
}

export function openMenuChild(id) {
  $("#menuDialog").close();
  $(id).showModal();
}

export function initDialogs() {
  document.querySelectorAll("dialog").forEach(bindDialog);
  window.alert = showNotice;
  $("#menuButton").addEventListener("click", openMenu);
  $("#adminTabButton").addEventListener("click", () => fillBannerStrip($("#adminBanners")));
  $("#adminOpenButton").addEventListener("click", () => {
    $("#menuDialog").close();
    $("#adminTabButton").click();
  });
}
