// tools/set-version.mjs writes the release number into index.html.
const VERSION = document.querySelector('meta[name="psm-app-version"]').content;

async function fetchPartial(name) {
  const response = await fetch(`./partials/${name}.html?v=${VERSION}`);
  if (!response.ok) throw new Error(`${name}.html: HTTP ${response.status}`);
  return await response.text();
}

async function boot() {
  try {
    window.psmLoading?.status("画面を準備しています");

    // Runs alongside the HTML downloads, but app.js still waits for its answer:
    // the app must not start saving a sync that a version reload would interrupt.
    const versionCheck = import(`./version-check.js?v=${VERSION}`).then(async (module) => ({
      watchForUpdates: module.watchForUpdates,
      reloading: await module.checkOnLaunch(),
    }));
    versionCheck.catch(() => {});

    // User UI is split from index.html. Admin HTML is isolated in admin-only partials.
    const [auth, app, dialogs, adminMenu, adminPanel, adminDialog] = await Promise.all([
      fetchPartial("auth-gate"),
      fetchPartial("app-shell"),
      fetchPartial("dialogs"),
      fetchPartial("admin-menu"),
      fetchPartial("admin-panel"),
      fetchPartial("admin-dialog"),
    ]);

    document.querySelector("#authMount").innerHTML = auth;
    document.querySelector("#appMount").innerHTML = app;
    const versionLabel = document.querySelector("#psmMenuAppVersion");
    if (versionLabel) versionLabel.textContent = VERSION;
    document.querySelector("#dialogsMount").innerHTML = dialogs;

    // These mounts are hidden by their own admin-only/tab-panel state until app.js
    // confirms that the signed-in account is an administrator.
    document.querySelector("#adminMenuMount").innerHTML = adminMenu;
    document.querySelector("#adminPanelMount").innerHTML = adminPanel;
    document.querySelector("#adminDialogMount").innerHTML = adminDialog;

    const { watchForUpdates, reloading } = await versionCheck;
    if (reloading) return;
    watchForUpdates();
    await import(`./app.js?v=${VERSION}`);
  } catch (error) {
    console.error("Application bootstrap failed:", error);
    window.psmLoading?.error(error);
  }
}

boot();
