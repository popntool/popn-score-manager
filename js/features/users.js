import { loadRivals, toggleRival } from "../api/rivals.js?v=20261231021";
import { loadUsers, searchUsers } from "../api/users.js?v=20261231021";
import { $, debounce, escapeHtml, pagerControls, scrollPageTo, writeClipboard } from "../lib/dom.js?v=20261231021";
import { updateSortDirectionLabels } from "../lib/sort-labels.js?v=20261231021";
import { rankUsers } from "../lib/user-ranking.js?v=20261231021";
import { state } from "../state.js?v=20261231021";

const PAGE_SIZE = 50;
export const refreshUserSortLabels = () => updateSortDirectionLabels($("#userSortField"), $("#userSortOrder"));

// Renders the loaded rows; loading them is refreshUsers().
export function renderUserPage(page = state.userPage) {
  state.userPage = renderUsers(state.userRows, page, new Set(state.rivals.map((x) => x.user_id)), state.myUserId);
}

export async function refreshUsers(reset = false) {
  if (reset) state.userPage = 1;
  const request = ++state.userRequest,
    version = state.selectedGameVersion?.id,
    search = $("#userSearchInput").value;
  const everyone = await loadUsers(version);
  // An older search/version request must never overwrite a newer result or page.
  if (
    request !== state.userRequest ||
    version !== state.selectedGameVersion?.id ||
    search !== $("#userSearchInput").value
  )
    return;
  state.allUsers = everyone;
  state.userRows = searchUsers(everyone, search);
  renderUserPage();
}

const scrollUserListTop = () =>
  scrollPageTo($("#usersPanel"), () => ($("header")?.getBoundingClientRect().height || 0) + 8);

// One user: name and figures, with the rank before the name and a button on the right.
export const userRow = (x, rankHtml, buttonHtml) =>
  `<article class="user-row"><strong class="user-row-name">${rankHtml}${escapeHtml(x.username)}</strong>${buttonHtml}<div class="user-row-metrics"><span class="user-row-metric"><small>最高クリア</small><strong>${x.highest_clear_level ? `Lv.${x.highest_clear_level}` : "－"}</strong></span><span class="user-row-metric"><small>ポップンクラス</small><strong>${x.official_popn_class == null ? "－" : Number(x.official_popn_class).toFixed(2)}</strong></span><span class="user-row-metric"><small>PSR</small><strong>${x.pop_class == null ? "－" : Number(x.pop_class) < 0 ? "未集計" : Number(x.pop_class).toFixed(2)}</strong></span><span class="user-row-metric"><small>ポプともID</small><strong>${x.poptomo_id ? `<button class="poptomo-copy" type="button" data-copy-poptomo="${escapeHtml(x.poptomo_id)}" aria-label="ポプともID ${escapeHtml(x.poptomo_id)} をコピー">${escapeHtml(x.poptomo_id)}</button>` : "－"}</strong></span></div></article>`;

export async function copyPoptomo(event) {
  const button = event.target.closest("[data-copy-poptomo]");
  if (!button) return false;
  try {
    await writeClipboard(button.dataset.copyPoptomo);
    alert("ポプともIDをコピーしました。");
  } catch (error) {
    alert(`コピーできませんでした：${error.message || error}`);
  }
  return true;
}

function renderUsers(rows, page = 1, rivalIds = new Set(), myId = null) {
  const list = document.querySelector("#userList");
  if (!rows.length) {
    list.innerHTML = '<div class="empty">該当するユーザーがいません。</div>';
    return 1;
  }
  const field = document.querySelector("#userSortField")?.value || "pop_class",
    direction = (document.querySelector("#userSortOrder")?.value || "desc") === "desc" ? -1 : 1,
    sorted = [...rows].sort((a, b) => {
      const priority = ["pop_class", "official_popn_class", "highest_clear_level", "username"],
        compare = (key, dir) =>
          key === "username"
            ? String(a.username || "").localeCompare(String(b.username || ""), "ja") * dir
            : ((Number(a[key]) || 0) - (Number(b[key]) || 0)) * dir;
      let result = compare(field, direction);
      if (result) return result;
      for (const key of priority) {
        if (key === field) continue;
        result = compare(key, key === "username" ? 1 : -1);
        if (result) return result;
      }
      return String(a.user_id || "").localeCompare(String(b.user_id || ""), "ja");
    }),
    pages = Math.ceil(sorted.length / PAGE_SIZE),
    current = Math.min(Math.max(1, Number(page) || 1), pages),
    start = (current - 1) * PAGE_SIZE,
    ranks = rankUsers(state.allUsers, field),
    rankLabel = (user) =>
      ranks.size ? `<span class="user-row-rank">${ranks.has(user.user_id) ? `${ranks.get(user.user_id)}位` : "－"}</span>` : "";
  list.innerHTML =
    sorted
      .slice(start, start + PAGE_SIZE)
      .map(
        (x) =>
          userRow(
            x,
            rankLabel(x),
            x.user_id === myId
              ? ""
              : `<button type="button" class="rival-star ${rivalIds.has(x.user_id) ? "is-active" : ""}" data-rival-id="${escapeHtml(x.user_id)}" aria-label="${rivalIds.has(x.user_id) ? "ライバル解除" : "ライバル登録"}" aria-pressed="${rivalIds.has(x.user_id)}">${rivalIds.has(x.user_id) ? "★" : "☆"}</button>`,
          ),
      )
      .join("") +
    `<nav class="score-pager"><span>${sorted.length.toLocaleString("ja-JP")}人</span>${pagerControls(current, pages, "user-page")}</nav>`;
  return current;
}

export function initUsers() {
  refreshUserSortLabels();
  $("#userSearchInput").addEventListener(
    "input",
    debounce(() => refreshUsers(true).catch(console.error), 350),
  );
  $("#userList").addEventListener("click", async (event) => {
    const star = event.target.closest("[data-rival-id]");
    if (star) {
      try {
        await toggleRival(star.dataset.rivalId);
        state.rivals = await loadRivals();
        renderUserPage();
      } catch (error) {
        alert(error.message || error);
      }
      return;
    }
    if (await copyPoptomo(event)) return;
    const pageButton = event.target.closest("[data-user-page]");
    if (pageButton && !pageButton.disabled) {
      renderUserPage(Number(pageButton.dataset.userPage));
      scrollUserListTop();
    }
  });
  $("#userList").addEventListener("change", (event) => {
    if (event.target.matches("[data-user-page-select]")) {
      renderUserPage(Number(event.target.value));
      scrollUserListTop();
    }
  });
  $("#userSortField").addEventListener("change", (event) => {
    refreshUserSortLabels();
    $("#userSortOrder").value = event.target.value === "username" ? "asc" : "desc";
    renderUserPage(1);
  });
  $("#userSortOrder").addEventListener("change", () => {
    renderUserPage(1);
  });
}
