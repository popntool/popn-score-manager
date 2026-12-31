import { activeTab, showTab } from "./tabs.js?v=20261231012";
import { $ } from "../lib/dom.js?v=20261231012";

export function setSearchOpen(open) {
  $("#scoreSearchField").hidden = !open;
  $("#headerSearchButton").setAttribute("aria-expanded", String(open));
}

export function initHeaderSearch() {
  $("#headerSearchButton").addEventListener("click", () => {
    if (activeTab() === "users") {
      window.scrollTo(0, 0);
      $("#userSearchInput").focus();
      return;
    }
    const onScores = activeTab() === "scores",
      input = $("#searchInput");
    if (onScores && !$("#scoreSearchField").hidden && !input.value && window.scrollY < 8) {
      setSearchOpen(false);
      return;
    }
    if (!onScores) showTab("scores");
    setSearchOpen(true);
    window.scrollTo(0, 0);
    // Focus inside the tap itself, or iPhone does not open the keyboard.
    input.focus({ preventScroll: true });
  });
}
