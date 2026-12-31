import { isConfigured } from "../api/supabase.js?v=20261231004";
import { refreshAdminNotices } from "./admin/index.js?v=20261231004";
import { renderAdmin } from "./admin/list.js?v=20261231004";
import { refreshUsers } from "./users.js?v=20261231004";
import { state } from "../state.js?v=20261231004";

export const activeTab = () => document.querySelector(".tabs button.active")?.dataset.tab || "scores";

function showTab(name) {
  document.querySelectorAll(".tab-panel").forEach((p) => (p.hidden = p.id !== name + "Panel"));
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  const overview = document.querySelector("#scoreOverview"),
    visible = name === "scores";
  overview.hidden = !visible;
  overview.style.display = visible ? "" : "none";
}

export function initTabs() {
  for (const button of document.querySelectorAll(".tabs button"))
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
