import { loadMyProfile } from "../api/auth.js?v=20261231022";
import { saveVisibility } from "../api/rivals.js?v=20261231022";
import { invalidateUserCache } from "../api/users.js?v=20261231022";
import { openMenuChild } from "./dialogs.js?v=20261231022";
import { refreshUsers } from "./users.js?v=20261231022";
import { $ } from "../lib/dom.js?v=20261231022";
import { state } from "../state.js?v=20261231022";

export function initVisibility() {
  $("#visibilityButton").addEventListener("click", async () => {
    try {
      const p = await loadMyProfile(state.myUserId),
        f = $("#visibilityForm");
      $("#poptomoIdInput").value = p.poptomo_id || "";
      $("#poptomoPublicInput").checked = Boolean(p.poptomo_public);
      for (const key of [
        "highest_clear_public",
        "popn_class_public",
        "psr_public",
        "rival_scores_public",
        "rival_medals_public",
      ])
        f.elements[key].checked = Boolean(p[key]);
      openMenuChild("#visibilityDialog");
    } catch (e) {
      alert(e.message || e);
    }
  });
  $("#visibilityForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const f = event.currentTarget;
    try {
      await saveVisibility({
        poptomo_id: $("#poptomoIdInput").value,
        poptomo_public: $("#poptomoPublicInput").checked,
        ...Object.fromEntries(
          ["highest_clear_public", "popn_class_public", "psr_public", "rival_scores_public", "rival_medals_public"].map(
            (k) => [k, f.elements[k].checked],
          ),
        ),
      });
      invalidateUserCache();
      f.querySelector(".error").textContent = "";
      await refreshUsers();
      alert("公開設定を保存しました。");
    } catch (e) {
      f.querySelector(".error").textContent = e.message || e;
    }
  });
}
