// Keeps the open tab, search conditions and page across reloads of the same browser
// tab. sessionStorage is deliberate: a newly opened tab starts from the user's
// default level instead of conditions left over from another day.
import { setFilterPicker } from "./filter-pickers.js?v=20270101001";
import { refreshScoreSortLabels } from "./score-filters.js?v=20270101001";
import { activeTab } from "./tabs.js?v=20270101001";
import { refreshUserSortLabels } from "./users.js?v=20270101001";
import { $ } from "../lib/dom.js?v=20270101001";
import { state } from "../state.js?v=20270101001";

const KEY = "psm-view-state";
const TEXTS = ["#searchInput", "#userSearchInput"];
const SELECTS = [
  "#levelFilter",
  "#versionFilter",
  "#scoreSortField",
  "#scoreSortOrder",
  "#userSortField",
  "#userSortOrder",
];
const PICKERS = ["#medalFilter", "#currentMedalFilter", "#rankFilter", "#currentRankFilter"];

// False until the saved state has been applied, so an early reload cannot overwrite it.
let ready = false;

function read() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

function save() {
  if (!ready) return;
  const values = Object.fromEntries([...TEXTS, ...SELECTS, ...PICKERS].map((id) => [id, $(id).value]));
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        tab: activeTab(),
        classGroup: state.classGroup,
        scorePage: state.scorePage,
        userPage: state.userPage,
        values,
      }),
    );
  } catch {
    // Storage unavailable: the page simply starts from the defaults next time.
  }
}

// Runs once, after the options the state refers to exist. Returns null if there is nothing to restore.
export function restoreViewState() {
  if (ready) return null;
  ready = true;
  const saved = read();
  if (!saved?.values) return null;
  for (const id of TEXTS) $(id).value = saved.values[id] || "";
  for (const id of SELECTS) {
    const value = saved.values[id];
    if ([...$(id).options].some((option) => option.value === value)) $(id).value = value;
  }
  for (const id of PICKERS) setFilterPicker(id, saved.values[id]);
  refreshScoreSortLabels();
  refreshUserSortLabels();
  state.classGroup = saved.classGroup === "other" ? "other" : "current";
  state.scorePage = Number(saved.scorePage) || 1;
  state.userPage = Number(saved.userPage) || 1;
  return saved;
}

export function openRestoredTab(tab) {
  if (tab === activeTab()) return;
  [...document.querySelectorAll(".tabs button[data-tab]")].find((button) => button.dataset.tab === tab)?.click();
}

// Signing out: the next person on this device must not see these conditions.
export function clearViewState() {
  ready = false;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}

export function initViewState() {
  window.addEventListener("pagehide", save);
  // Phones may discard a background tab without pagehide.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) save();
  });
}
