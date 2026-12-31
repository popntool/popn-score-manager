import { saveDisplayPreferences } from "../api/auth.js?v=20261231024";
import { isConfigured } from "../api/supabase.js?v=20261231024";
import { openMenuChild } from "./dialogs.js?v=20261231024";
import { applyFilters } from "./score-filters.js?v=20261231024";
import { $ } from "../lib/dom.js?v=20261231024";

async function toggleTheme() {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(theme);
  try {
    await saveDisplayPreferences({ theme });
  } catch (error) {
    alert(`表示設定を保存できませんでした：${error.message || error}`);
  }
}

export function setTheme(theme) {
  const v = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = v;
  document.querySelector("#themeLabel").textContent = v === "light" ? "ライト" : "ダーク";
  document.querySelector('meta[name="theme-color"]').content = v === "dark" ? "#0c0e13" : "#ffffff";
  localStorage.setItem("popn-theme", v);
}

export function initSettings() {
  setTheme(localStorage.getItem("popn-theme") === "dark" ? "dark" : "light");
  $("#setupNotice").hidden = isConfigured;
  $("#displaySettingsButton").addEventListener("click", () => openMenuChild("#displaySettingsDialog"));
  $("#settingsThemeButton").addEventListener("click", toggleTheme);
  $("#defaultLevelFilter").addEventListener("change", async (event) => {
    const value = event.target.value;
    localStorage.setItem("popn-default-level", value);
    $("#levelFilter").value = value;
    applyFilters(true);
    try {
      await saveDisplayPreferences({ defaultLevel: value });
    } catch (error) {
      alert(`表示設定を保存できませんでした：${error.message || error}`);
    }
  });
}
