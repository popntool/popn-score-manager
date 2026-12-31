// Phone users expect the back gesture/button to close the open dialog instead of
// leaving the site. While any dialog is open, one extra history entry is kept;
// going back consumes it and closes the front dialog.
const MARK = "psmDialog";
// Menu -> child transitions close one dialog and open the next, sometimes after
// awaiting data. Wait before dropping the entry so those do not fight over it.
const RELEASE_DELAY_MS = 400;

const openDialogs = [];
let armed = false;
let releasing = false;
let releaseTimer = 0;

function arm() {
  clearTimeout(releaseTimer);
  // While history.back() is in flight, the popstate handler re-arms instead.
  if (armed || releasing) return;
  history.pushState({ [MARK]: true }, "");
  armed = true;
}

function scheduleRelease() {
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    if (openDialogs.length || !armed) return;
    armed = false;
    releasing = true;
    history.back();
  }, RELEASE_DELAY_MS);
}

function trackDialog(dialog) {
  const index = openDialogs.indexOf(dialog);
  if (dialog.open && index < 0) openDialogs.push(dialog);
  else if (!dialog.open && index >= 0) openDialogs.splice(index, 1);
  if (openDialogs.length) arm();
  else if (armed) scheduleRelease();
}

function closeFrontDialog() {
  const dialog = openDialogs.at(-1);
  if (!dialog) return;
  // Follow the on-screen back button when the dialog has one (it returns to its parent).
  const backButton = dialog.querySelector("[data-menu-back], [data-dialog-back]");
  if (backButton && !backButton.hidden && !backButton.disabled) backButton.click();
  // An explicit empty value keeps a confirmation from reusing an earlier "ok".
  else dialog.close("");
}

function onPopState() {
  if (releasing) {
    releasing = false;
    if (openDialogs.length) arm();
    return;
  }
  if (!armed) return;
  armed = false;
  closeFrontDialog();
  // The observer reports the result; re-arm at once if other dialogs remain below.
  if (openDialogs.some(dialog => dialog.open)) arm();
}

export function initBackNavigation() {
  // A reload while a dialog was open leaves the page on the extra entry.
  if (history.state?.[MARK]) armed = true;
  if (armed) scheduleRelease();
  window.addEventListener("popstate", onPopState);
  // Dialogs are also added later (the guide is loaded on demand), so watch the document.
  new MutationObserver(records => {
    for (const dialog of new Set(records.map(record => record.target))) {
      if (dialog instanceof HTMLDialogElement) trackDialog(dialog);
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
}
