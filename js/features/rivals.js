import { loadRivals, toggleRival } from "../api/rivals.js?v=20270101005";
import { loadUsers } from "../api/users.js?v=20270101005";
import { openMenuChild } from "./dialogs.js?v=20270101005";
import { copyPoptomo, renderUserPage, userRow } from "./users.js?v=20270101005";
import { $, escapeHtml } from "../lib/dom.js?v=20270101005";
import { state } from "../state.js?v=20270101005";

// Highest class first. The figures come from the user list, which may still be loading.
function showRivals(users = []) {
  const known = new Map(users.map((user) => [user.user_id, user])),
    rivals = state.rivals
      .map((rival) => ({ ...rival, ...known.get(rival.user_id) }))
      .sort((a, b) => (Number(b.official_popn_class) || 0) - (Number(a.official_popn_class) || 0));
  $("#rivalCount").textContent = `${rivals.length}/10人`;
  $("#rivalListContent").innerHTML =
    rivals
      .map((rival) =>
        userRow(
          rival,
          "",
          `<button type="button" class="rival-remove" data-remove-rival="${escapeHtml(rival.user_id)}">解除</button>`,
        ),
      )
      .join("") || '<p class="empty">登録したライバルはいません。<br>「ユーザー」の☆を押すと登録できます。</p>';
}

async function showRivalFigures() {
  showRivals(state.allUsers || []);
  if (!state.rivals.length) return;
  try {
    showRivals(await loadUsers(state.selectedGameVersion?.id));
  } catch (error) {
    console.warn("ライバルの記録を取得できませんでした", error);
  }
}

export function initRivals() {
  $("#rivalListButton").addEventListener("click", async () => {
    try {
      state.rivals = await loadRivals();
      openMenuChild("#rivalListDialog");
      await showRivalFigures();
    } catch (e) {
      alert(e.message || e);
    }
  });
  $("#rivalListContent").addEventListener("click", async (event) => {
    if (await copyPoptomo(event)) return;
    const b = event.target.closest("[data-remove-rival]");
    if (!b) return;
    try {
      await toggleRival(b.dataset.removeRival);
      state.rivals = await loadRivals();
      await showRivalFigures();
      renderUserPage();
    } catch (e) {
      alert(e.message || e);
    }
  });
}
