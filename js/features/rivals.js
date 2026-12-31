import { loadRivals, toggleRival } from "../api/rivals.js?v=20261231010";
import { openMenuChild } from "./dialogs.js?v=20261231010";
import { renderUserPage } from "./users.js?v=20261231010";
import { $, escapeHtml } from "../lib/dom.js?v=20261231010";
import { state } from "../state.js?v=20261231010";

function showRivals() {
  const list = $("#rivalListContent");
  $("#rivalCount").textContent = `${state.rivals.length}/10人`;
  list.innerHTML = state.rivals.length
    ? state.rivals
        .map(
          (r) =>
            `<div class="rival-entry"><strong>${escapeHtml(r.username)}</strong><button type="button" data-remove-rival="${escapeHtml(r.user_id)}" class="sub-button">★ 解除</button></div>`,
        )
        .join("")
    : '<p class="empty">登録したライバルはいません。</p>';
}

export function initRivals() {
  $("#rivalListButton").addEventListener("click", async () => {
    try {
      state.rivals = await loadRivals();
      showRivals();
      openMenuChild("#rivalListDialog");
    } catch (e) {
      alert(e.message || e);
    }
  });
  $("#rivalListContent").addEventListener("click", async (event) => {
    const b = event.target.closest("[data-remove-rival]");
    if (!b) return;
    try {
      await toggleRival(b.dataset.removeRival);
      state.rivals = await loadRivals();
      showRivals();
      renderUserPage();
    } catch (e) {
      alert(e.message || e);
    }
  });
}
