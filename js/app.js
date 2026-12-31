import { onAuthChange } from "./api/auth.js?v=20261231030";
import { initAdminCorrections } from "./features/admin/corrections.js?v=20261231030";
import { initAdminEditor } from "./features/admin/editor.js?v=20261231030";
import { initAdmin } from "./features/admin/index.js?v=20261231030";
import { initAdminTools } from "./features/admin/tools.js?v=20261231030";
import { initAuthGate } from "./features/auth-gate.js?v=20261231030";
import { initAverageScores } from "./features/average-scores.js?v=20261231030";
import { initBackNavigation } from "./features/back-navigation.js?v=20261231030";
import { initDialogs } from "./features/dialogs.js?v=20261231030";
import { initFilterPickers } from "./features/filter-pickers.js?v=20261231030";
import { initGuide } from "./features/guide.js?v=20261231030";
import { initHeaderSearch } from "./features/header-search.js?v=20261231030";
import { initImageShare } from "./features/image-share.js?v=20261231030";
import { initDeleteAccount } from "./features/delete-account.js?v=20261231030";
import { initMyPage } from "./features/my-page.js?v=20261231030";
import { initClassHistory } from "./features/class-history.js?v=20261231030";
import { initPolicy } from "./features/policy.js?v=20261231030";
import { initRequests } from "./features/requests.js?v=20261231030";
import { initRivals } from "./features/rivals.js?v=20261231030";
import { initScoreEditor } from "./features/score-editor.js?v=20261231030";
import { initScoreFilters } from "./features/score-filters.js?v=20261231030";
import { prepareNextLoadingBanners } from "./features/random-banners.js?v=20261231030";
import { initMedalBar, initClassTabs } from "./features/score-list.js?v=20261231030";
import { initSettings } from "./features/settings.js?v=20261231030";
import { initSongDetail } from "./features/song-detail.js?v=20261231030";
import { initSyncGuide } from "./features/sync-guide.js?v=20261231030";
import { importHash } from "./features/sync-import.js?v=20261231030";
import { initSyncResults } from "./features/sync-results.js?v=20261231030";
import { initTabs } from "./features/tabs.js?v=20261231030";
import { initUpdateHistory } from "./features/update-history.js?v=20261231030";
import { initUsers } from "./features/users.js?v=20261231030";
import { initViewState } from "./features/view-state.js?v=20261231030";
import { initVisibility } from "./features/visibility.js?v=20261231030";
import { initSession, refreshAuth } from "./session.js?v=20261231030";

for (const init of [
  initSession,
  initScoreFilters,
  initMedalBar,
  initClassTabs,
  initHeaderSearch,
  initAverageScores,
  initSettings,
  initDialogs,
  initBackNavigation,
  initTabs,
  initAuthGate,
  initSyncResults,
  initRequests,
  initSyncGuide,
  initScoreEditor,
  initUsers,
  initImageShare,
  initUpdateHistory,
  initClassHistory,
  initGuide,
  initPolicy,
  initFilterPickers,
  initMyPage,
  initDeleteAccount,
  initAdmin,
  initAdminTools,
  initAdminEditor,
  initAdminCorrections,
  initRivals,
  initVisibility,
  initSongDetail,
  initViewState,
])
  init();

onAuthChange(() => refreshAuth(false));
try {
  await refreshAuth();
  window.psmLoading?.status("表示データを確認しています", 84);
  await importHash();
  window.psmLoading?.status("表示を仕上げています", 94);
  window.psmLoading?.finish();
  prepareNextLoadingBanners();
} catch (error) {
  console.error("Initial loading failed:", error);
  window.psmLoading?.error(error);
}
