import { onAuthChange } from "./api/auth.js?v=20261231015";
import { initAdminCorrections } from "./features/admin/corrections.js?v=20261231015";
import { initAdminEditor } from "./features/admin/editor.js?v=20261231015";
import { initAdmin } from "./features/admin/index.js?v=20261231015";
import { initAdminTools } from "./features/admin/tools.js?v=20261231015";
import { initAuthGate } from "./features/auth-gate.js?v=20261231015";
import { initAverageScores } from "./features/average-scores.js?v=20261231015";
import { initBackNavigation } from "./features/back-navigation.js?v=20261231015";
import { initDialogs } from "./features/dialogs.js?v=20261231015";
import { initFilterPickers } from "./features/filter-pickers.js?v=20261231015";
import { initGuide } from "./features/guide.js?v=20261231015";
import { initHeaderSearch } from "./features/header-search.js?v=20261231015";
import { initImageShare } from "./features/image-share.js?v=20261231015";
import { initMyPage } from "./features/my-page.js?v=20261231015";
import { initPsrHistory } from "./features/psr-history.js?v=20261231015";
import { initRequests } from "./features/requests.js?v=20261231015";
import { initRivals } from "./features/rivals.js?v=20261231015";
import { initScoreEditor } from "./features/score-editor.js?v=20261231015";
import { initScoreFilters } from "./features/score-filters.js?v=20261231015";
import { prepareNextLoadingBanners } from "./features/random-banners.js?v=20261231015";
import { initMedalBar, initPsrTabs } from "./features/score-list.js?v=20261231015";
import { initSettings } from "./features/settings.js?v=20261231015";
import { initSongDetail } from "./features/song-detail.js?v=20261231015";
import { initSyncGuide } from "./features/sync-guide.js?v=20261231015";
import { importHash } from "./features/sync-import.js?v=20261231015";
import { initSyncResults } from "./features/sync-results.js?v=20261231015";
import { initTabs } from "./features/tabs.js?v=20261231015";
import { initUpdateHistory } from "./features/update-history.js?v=20261231015";
import { initUsers } from "./features/users.js?v=20261231015";
import { initViewState } from "./features/view-state.js?v=20261231015";
import { initVisibility } from "./features/visibility.js?v=20261231015";
import { initSession, refreshAuth } from "./session.js?v=20261231015";

for (const init of [
  initSession,
  initScoreFilters,
  initMedalBar,
  initPsrTabs,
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
  initPsrHistory,
  initGuide,
  initFilterPickers,
  initMyPage,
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
