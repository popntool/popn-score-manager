import { isAdmin, loadVersions } from "./api/admin.js?v=20261231012";
import { currentUser, discardRejectedSession, loadMyProfile } from "./api/auth.js?v=20261231012";
import { loadCatalogRevision, loadScoreCatalogCached } from "./api/catalog-cache.js?v=20261231012";
import { saveMyPsrSummary } from "./api/psr-summary.js?v=20261231012";
import { loadRivals } from "./api/rivals.js?v=20261231012";
import { HIGH_CHEERS_SLUG } from "./api/scores.js?v=20261231012";
import { isConfigured } from "./api/supabase.js?v=20261231012";
import { invalidateUserCache } from "./api/users.js?v=20261231012";
import { populateAdminMasterFilters } from "./features/admin/index.js?v=20261231012";
import { applyFilters, populateVersionFilter } from "./features/score-filters.js?v=20261231012";
import { setTheme } from "./features/settings.js?v=20261231012";
import { activeTab } from "./features/tabs.js?v=20261231012";
import { refreshUsers } from "./features/users.js?v=20261231012";
import { clearViewState, openRestoredTab, restoreViewState } from "./features/view-state.js?v=20261231012";
import { $, escapeHtml } from "./lib/dom.js?v=20261231012";
import { state } from "./state.js?v=20261231012";

let preferenceUserId = null,
  scoreLoadKey = "",
  adminCheckedUserId = null,
  rivalsLoadedUserId = null,
  refreshAuthPromise = null,
  sessionCheckedUserId = null;

export async function refreshGameVersions(force = false) {
  if (state.gameVersions.length && !force) return;
  const all = await loadVersions();
  state.gameVersions = all.filter((v) => Number(v.sort_order) >= 29 && Number(v.sort_order) < 100);
  const current =
    state.gameVersions.find((v) => v.is_current) || state.gameVersions.find((v) => v.slug === HIGH_CHEERS_SLUG);
  if (!current) throw new Error("スコア閲覧用のゲームバージョンがありません。");
  const saved = localStorage.getItem("popn-game-version");
  state.selectedGameVersion = state.gameVersions.find((v) => v.id === saved) || current;
  const select = $("#gameVersionSelect");
  select.innerHTML = state.gameVersions
    .map((v) => `<option value="${escapeHtml(v.id)}">${escapeHtml(v.name)}</option>`)
    .join("");
  select.value = state.selectedGameVersion.id;
  const link = $("#syncDialog .official-link");
  if (link) {
    link.hidden = !state.selectedGameVersion.sync_path;
    if (state.selectedGameVersion.sync_path)
      link.href = `https://p.eagate.573.jp${state.selectedGameVersion.sync_path}playdata/mu_top.html?page=0&version=-1&bemani=0&category=0&keyword=&sort=music&sort_type=up`;
  }
}

function setScoreLoading(loading) {
  const panel = $("#scoresPanel"),
    loader = $("#scoreLoading"),
    overview = $("#scoreOverview");
  panel?.classList.toggle("is-score-loading", loading);
  if (loader) loader.hidden = !loading;
  if (overview && loading) overview.hidden = true;
}

async function performRefreshAuth(resetPage = true) {
  window.psmLoading?.status("アカウントを確認しています", 18);
  const user = await currentUser();
  state.myUserId = user?.id || null;
  // Requests that do not need each other's result start together. Attach handlers now:
  // a rejection must surface where the task is awaited, not as an unhandled rejection.
  const start = (task) => {
    task.catch(() => {});
    return task;
  };
  const versionsTask = start(isConfigured ? refreshGameVersions() : Promise.resolve());
  if (!user) {
    await versionsTask;
    state.rivals = [];
    rivalsLoadedUserId = null;
    document.body.classList.remove("auth-pending", "auth-guest", "auth-user");
    document.body.classList.add("auth-guest");
    $("#logoutButton").hidden = true;
    invalidateUserCache();
    state.userRows = [];
    state.userRequest++;
    preferenceUserId = null;
    state.officialPopnClass = null;
    clearViewState();
    $("#playerName").textContent = "";
    $("#officialPopnClass").textContent = "－";
    state.isAdmin = false;
    adminCheckedUserId = null;
    state.scores = [];
    scoreLoadKey = "";
    state.scoreDataDirty = true;
    setScoreLoading(false);
    $("#scoreOverview").hidden = true;
    return;
  }
  const profileTask = start(loadMyProfile(user.id));
  const adminTask = adminCheckedUserId !== user.id ? isAdmin().catch(() => false) : null;
  const rivalsTask = rivalsLoadedUserId !== user.id ? loadRivals().catch(() => []) : null;
  const revisionTask =
    isConfigured && (state.scoreDataDirty || !state.scores.length) ? start(loadCatalogRevision()) : null;
  await versionsTask;
  if (rivalsTask) {
    state.rivals = await rivalsTask;
    rivalsLoadedUserId = user.id;
  }
  document.body.classList.remove("auth-pending", "auth-guest", "auth-user");
  document.body.classList.add("auth-user");
  $("#logoutButton").hidden = false;
  const showLoading = !state.scores.length;
  try {
    if (showLoading) setScoreLoading(true);
    let profile;
    try {
      profile = await profileTask;
    } catch (error) {
      if (await discardRejectedSession()) return performRefreshAuth(resetPage);
      throw error;
    }
    $("#playerName").textContent = String(profile?.username || user.user_metadata?.username || "PLAYER");
    state.officialPopnClass = profile?.official_popn_class == null ? null : Number(profile.official_popn_class);
    $("#officialPopnClass").textContent = Number.isFinite(state.officialPopnClass)
      ? state.officialPopnClass.toFixed(2)
      : "－";
    if (preferenceUserId !== user.id) {
      setTheme(profile.theme);
      const level = profile.default_level == null ? "ALL" : String(profile.default_level);
      $("#defaultLevelFilter").value = level;
      $("#levelFilter").value = level;
      preferenceUserId = user.id;
    }
    if (adminTask) {
      state.isAdmin = await adminTask;
      adminCheckedUserId = user.id;
    }
    document.querySelectorAll(".admin-only").forEach((x) => (x.hidden = !state.isAdmin));
    const nextScoreKey = `${user.id}|${state.selectedGameVersion?.id || ""}`;
    if (isConfigured && (state.scoreDataDirty || scoreLoadKey !== nextScoreKey || !state.scores.length)) {
      window.psmLoading?.status("曲データを読み込んでいます", 58);
      state.scores = await loadScoreCatalogCached(user.id, state.selectedGameVersion, revisionTask);
      // Only the user list reads this summary, so the score list does not wait for it.
      saveMyPsrSummary(state.scores, state.selectedGameVersion)
        .catch((error) => console.error(error))
        .finally(invalidateUserCache);
      scoreLoadKey = nextScoreKey;
      state.scoreDataDirty = false;
    } else if (!isConfigured) {
      state.scores = [];
      scoreLoadKey = "";
    }
    populateVersionFilter();
    if (state.isAdmin) populateAdminMasterFilters().catch((error) => console.error(error));
    // Only the first load of the page restores; later refreshes find nothing to restore.
    const restored = restoreViewState();
    applyFilters(restored ? false : resetPage);
    if (activeTab() === "scores") $("#scoreOverview").hidden = false;
    if (restored) openRestoredTab(restored.tab);
  } finally {
    if (showLoading) setScoreLoading(false);
  }
  // Confirm once per user, after the screen is ready, that the server still accepts the session.
  if (sessionCheckedUserId !== user.id) {
    sessionCheckedUserId = user.id;
    discardRejectedSession()
      .then((rejected) => {
        if (rejected) return refreshAuth();
      })
      .catch((error) => console.warn("Session check skipped", error));
  }
}
export async function refreshAuth(resetPage = true) {
  if (refreshAuthPromise) return refreshAuthPromise;
  refreshAuthPromise = performRefreshAuth(resetPage).finally(() => {
    refreshAuthPromise = null;
  });
  return refreshAuthPromise;
}

// The header button: shows what is saved on the server now, e.g. after a sync on another device.
async function reloadScores() {
  const button = $("#reloadScoresButton");
  if (button.getAttribute("aria-busy") === "true") return;
  button.classList.remove("is-done");
  button.setAttribute("aria-busy", "true");
  try {
    state.scoreDataDirty = true;
    // The shortest wait lets the arrow turn once, so a quick reload is still noticed.
    await Promise.all([refreshAuth(false), new Promise((resolve) => setTimeout(resolve, 800))]);
    if (activeTab() === "users") {
      invalidateUserCache();
      await refreshUsers();
    }
    button.classList.add("is-done");
    setTimeout(() => button.classList.remove("is-done"), 1500);
  } catch (error) {
    alert(`スコアを読み込めませんでした。${error.message || error}`);
  } finally {
    button.removeAttribute("aria-busy");
  }
}

export function initSession() {
  $("#reloadScoresButton").addEventListener("click", reloadScores);
  $("#gameVersionSelect").addEventListener("change", async (event) => {
    const previous = state.selectedGameVersion,
      found = state.gameVersions.find((v) => v.id === event.target.value);
    if (!found) return;
    state.selectedGameVersion = found;
    localStorage.setItem("popn-game-version", found.id);
    try {
      await refreshAuth();
      if (activeTab() === "users") await refreshUsers(true);
    } catch (error) {
      state.selectedGameVersion = previous;
      event.target.value = previous.id;
      localStorage.setItem("popn-game-version", previous.id);
      alert(error.message || error);
    }
  });
}
