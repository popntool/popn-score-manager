import { isConfigured } from "../api/supabase.js?v=20261231010";
import { refreshAdminNotices } from "./admin/index.js?v=20261231010";
import { renderAdmin } from "./admin/list.js?v=20261231010";
import { refreshUsers } from "./users.js?v=20261231010";
import { state } from "../state.js?v=20261231010";

export const activeTab = () => document.querySelector(".tabs button.active")?.dataset.tab || "scores";

// The tabs stay on screen while the page scrolls, so each one keeps its own position.
const scrollPositions = {};

export function showTab(name) {
  const previous = activeTab();
  if (previous !== name) scrollPositions[previous] = window.scrollY;
  document.querySelectorAll(".tab-panel").forEach((p) => (p.hidden = p.id !== name + "Panel"));
  document.querySelectorAll(".tabs button[data-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === name);
    if (b.dataset.tab === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  const overview = document.querySelector("#scoreOverview"),
    visible = name === "scores";
  overview.hidden = !visible;
  overview.style.display = visible ? "" : "none";
  window.scrollTo(0, previous === name ? 0 : scrollPositions[name] || 0);
}

export function initTabs() {
  for (const button of document.querySelectorAll(".tabs button[data-tab]"))
    button.addEventListener("click", async () => {
      if (button.dataset.tab === "admin" && !state.isAdmin) return;
      showTab(button.dataset.tab);
      if (button.dataset.tab === "admin") {
        await Promise.all([renderAdmin(), refreshAdminNotices()]);
      }
      if (button.dataset.tab === "users" && isConfigured) {
        try {
          await refreshUsers(false);
        } catch (error) {
          alert(`ユーザー一覧を読み込めませんでした。時間をおいて再試行してください。\n${error.message || error}`);
        }
      }
    });
}
