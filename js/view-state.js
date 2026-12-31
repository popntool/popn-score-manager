// Keeps the open tab, search conditions and page across reloads of the same browser
// tab. sessionStorage is deliberate: a newly opened tab starts from the user's
// default level instead of conditions left over from another day.
const KEY = "psm-view-state";

export function readViewState() {
  try {
    const state = JSON.parse(sessionStorage.getItem(KEY));
    return state && typeof state === "object" ? state : null;
  } catch {
    return null;
  }
}

export function clearViewState() {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

// collect() returns the state to keep, or null while there is nothing worth keeping.
export function saveViewStateOnLeave(collect) {
  const save = () => {
    const state = collect();
    if (!state) return;
    try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  };
  window.addEventListener("pagehide", save);
  // Phones may discard a background tab without pagehide.
  document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
}

// Only values the select still offers are applied.
export function setSelectValue(select, value) {
  if (!select || value == null) return;
  if ([...select.options].some(option => option.value === String(value))) select.value = String(value);
}
