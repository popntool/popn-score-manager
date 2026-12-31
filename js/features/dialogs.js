import { $ } from "../lib/dom.js?v=20261231005";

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
  if (open && !locked) lockPageScroll(window.scrollY);
  else if (!open && locked) {
    document.body.classList.remove("modal-open");
    document.body.style.top = "";
    window.scrollTo(0, lockedScroll);
  }
}

export function bindDialog(dialog) {
  dialog.addEventListener("close", () => queueMicrotask(syncDialogLock));
  new MutationObserver(syncDialogLock).observe(dialog, { attributes: true, attributeFilter: ["open"] });
  dialog
    .querySelectorAll("[data-dialog-close]")
    .forEach((button) => button.addEventListener("click", () => dialog.close()));
  dialog.querySelectorAll("[data-menu-back]").forEach((button) =>
    button.addEventListener("click", () => {
      const direct = dialog.dataset.openedFrom === "page";
      if (dialog.open) dialog.close();
      if (!direct) queueMicrotask(() => $("#menuDialog").showModal());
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

export function openMenuChild(id) {
  $("#menuDialog").close();
  $(id).showModal();
}

export function initDialogs() {
  document.querySelectorAll("dialog").forEach(bindDialog);
  window.alert = showNotice;
  $("#menuButton").addEventListener("click", () => $("#menuDialog").showModal());
  $("#reloadButton").addEventListener("click", (event) => {
    event.currentTarget.classList.add("is-loading");
    location.reload();
  });
}
