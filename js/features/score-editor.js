import { currentUser } from "../api/auth.js?v=20261231005";
import { saveScore } from "../api/scores.js?v=20261231005";
import { invalidateUserCache } from "../api/users.js?v=20261231005";
import { applyFilters } from "./score-filters.js?v=20261231005";
import { $ } from "../lib/dom.js?v=20261231005";
import {
  COOL_PERFECT,
  MEDALS,
  clearStatusFromMedal,
  currentMedalCode,
  currentMedalForNewSong,
  isCoolPerfect,
  medalFromClearStatus,
  medalInfo,
} from "../lib/medals.js?v=20261231005";
import { rankFromScore, rankImageUrl, songPopClass } from "../lib/rating.js?v=20261231005";
import { refreshAuth } from "../session.js?v=20261231005";
import { state } from "../state.js?v=20261231005";

let selectedSong = null;
function resizeManualTitle() {
  const el = $("#songTitleInput");
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.max(38, el.scrollHeight)}px`;
}

function setHistoryInput(row) {
  const input = $("#manualHistoryScore"),
    stored = Math.max(Number(row?.official_score) || 0, Number(row?.manual_history_score) || 0),
    display = Math.max(stored, Number(row?.version_score) || 0);
  input.value = display || "";
  input.dataset.stored = String(stored);
  input.dataset.display = String(display);
}

function historyValueForSave() {
  const input = $("#manualHistoryScore"),
    entered = Math.max(0, Number(input.value) || 0),
    stored = Math.max(0, Number(input.dataset.stored) || 0),
    display = Math.max(0, Number(input.dataset.display) || 0);
  return display > stored && entered === display ? stored : entered;
}

function updateCoolPerfectPreview() {
  const button = $("#medalPickerButton"),
    image = button.querySelector("img"),
    label = button.querySelector("span"),
    history = Math.max(0, Number($("#manualHistoryScore").value) || 0),
    current = Math.max(0, Number($("#manualScoreInput").value) || 0),
    cool = isCoolPerfect(Math.max(history, current)),
    info = medalInfo($("#manualForm [name=medal_code]").value);
  button.classList.toggle("cool-perfect-active", cool);
  button.disabled = cool;
  if (cool) {
    image.src = COOL_PERFECT.url;
    image.alt = COOL_PERFECT.label;
    image.hidden = false;
    label.hidden = true;
  } else {
    image.src = info.url;
    image.alt = info.label;
    image.hidden = !info.url;
    label.textContent = info.url ? "" : info.label;
    label.hidden = Boolean(info.url);
  }
  button.setAttribute("aria-label", cool ? "COOL PERFECT（100000点で自動）" : info.label);
  button.title = cool ? "COOL PERFECT（100000点で自動）" : info.label;
}

function renderManualRank(targetSelector, score, medalCode, labelPrefix) {
  const el = $(targetSelector),
    numericScore = Math.max(0, Number(score) || 0),
    code = String(medalCode || "none").toLowerCase();
  if (numericScore <= 0 && code === "none") {
    el.className = "rank-text rank-badge is-empty";
    el.replaceChildren(document.createTextNode("－"));
    el.setAttribute("aria-label", `${labelPrefix} －`);
    el.title = `${labelPrefix} －`;
    return;
  }
  const value = rankFromScore(numericScore, medalCode),
    img = document.createElement("img");
  img.src = rankImageUrl(value);
  img.alt = "";
  img.decoding = "async";
  el.className = "rank-text rank-badge";
  el.replaceChildren(img);
  el.setAttribute("aria-label", `${labelPrefix} ${value}`);
  el.title = `${labelPrefix} ${value}`;
}

function updateRankPreview() {
  const historyScore = Math.max(0, Number($("#manualHistoryScore").value) || 0),
    historyMedal = $("#manualForm [name=medal_code]").value,
    currentScore = Math.max(0, Number($("#manualScoreInput").value) || 0),
    status = $("#manualCurrentClearStatus").value,
    currentMedal = currentMedalCode({
      version_score: currentScore,
      current_clear_status: status,
      current_medal_code: $("#manualCurrentMedal").value,
    });
  renderManualRank("#manualHistoryRank", historyScore, historyMedal, "歴代ランク");
  renderManualRank("#manualRank", currentScore, currentMedal, "今作ランク");
  updateCoolPerfectPreview();
  const output = $("#manualPopClass");
  if (!selectedSong) {
    output.textContent = "－";
    return;
  }
  output.textContent = songPopClass(selectedSong, currentScore, status).toFixed(2);
}

async function openScoreEditor(button) {
  if (!(await currentUser())) {
    alert("スコアを登録するにはログインしてください。");
    return;
  }
  const row = state.scores.find((x) => x.id === button.dataset.editScore);
  if (!row) return;
  selectedSong = row;
  $("#songGenreInput").value = row.genre;
  $("#songTitleInput").value = `${row.title} / ${row.chart} ${row.level}`;
  $("#manualArtist").textContent = row.artist || "－";
  $("#manualArtist").title = row.artist || "";
  $("#manualArtist").hidden = false;
  $("#manualVersion").textContent = row.version_name || "未設定";
  $("#manualVersion").title = row.version_name || "未設定";
  $("#manualVersion").hidden = false;
  $("#manualWikiDifficulty").textContent = row.wiki_difficulty_text || "未設定";
  $("#manualWikiDifficulty").title = row.wiki_difficulty_text || "未設定";
  $("#manualWikiDifficulty").hidden = false;
  $("#songGenreInput").disabled = true;
  $("#songTitleInput").disabled = true;
  setHistoryInput(row);
  $("#historyScoreGuide").textContent = "選択中のゲームバージョンのスコアが上回る場合は同じ値を表示します";
  $("#manualScoreInput").value = row.version_score || 0;
  const displayRow = currentMedalForNewSong(row);
  chooseMedal(row.medal_code, false);
  chooseCurrentMedal(displayRow.current_medal_code || "none", displayRow.current_clear_status, false);
  updateRankPreview();
  $("#manualError").textContent = "";
  $("#manualDialog h2").textContent = "登録スコアを編集";
  $("#manualDialog").showModal();
  requestAnimationFrame(resizeManualTitle);
}

function chooseMedal(code, mirror = true) {
  const info = medalInfo(code),
    input = $("#manualForm [name=medal_code]"),
    button = $("#medalPickerButton"),
    image = button.querySelector("img"),
    label = button.querySelector("span");
  input.value = code;
  image.src = info.url;
  image.hidden = !info.url;
  label.textContent = info.url ? "" : code === "none" ? "－" : info.label;
  label.hidden = Boolean(info.url);
  button.title = info.label;
  button.setAttribute("aria-label", info.label);
  $("#medalPicker").hidden = true;
  if (mirror && selectedSong?.version_is_current && state.selectedGameVersion?.is_current)
    chooseCurrentMedal(code, "unplayed", false);
  updateRankPreview();
}

// Manual current medals use the same menu as historical medals, but are stored separately.
function chooseCurrentMedal(code, status = "unplayed", mirror = true) {
  const selected = MEDALS.some(([value]) => value === code) ? code : medalFromClearStatus(status);
  const info = medalInfo(selected),
    button = $("#currentMedalPickerButton"),
    img = button.querySelector("img"),
    label = button.querySelector("span");
  $("#manualCurrentMedal").value = selected;
  $("#manualCurrentClearStatus").value = clearStatusFromMedal(selected);
  img.src = info.url;
  img.alt = info.label;
  img.hidden = !info.url;
  label.textContent = selected === "none" ? "－" : info.label;
  label.hidden = Boolean(info.url);
  button.title = info.label;
  button.setAttribute("aria-label", info.label);
  button.setAttribute("aria-expanded", "false");
  $("#currentMedalPicker").hidden = true;
  if (mirror && selectedSong?.version_is_current && state.selectedGameVersion?.is_current) chooseMedal(selected, false);
  updateRankPreview();
}

// Display order of the medal pickers: "none" goes last.
export const PICKER_MEDALS = [
  ...MEDALS.filter(([code]) => code !== "none"),
  ...MEDALS.filter(([code]) => code === "none"),
];

const medalPickerHtml = (name) =>
  PICKER_MEDALS.map(
    ([code, label, file]) =>
      `<button type="button" class="compact-medal-option" data-${name}="${code}" aria-label="${label}" title="${label}">${file ? `<img src="${medalInfo(code).url}" alt="">` : EMPTY_OPTION}</button>`,
  ).join("");

export const EMPTY_OPTION = '<span class="compact-medal-empty" aria-hidden="true">－</span>';
export function initScoreEditor() {
  $("#manualScoreInput").addEventListener("input", updateRankPreview);
  $("#manualHistoryScore").addEventListener("input", updateRankPreview);
  $("#songTitleInput").addEventListener("input", resizeManualTitle);
  $("#manualForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selectedSong) {
      $("#manualError").textContent = "曲マスターから譜面を選択してください。";
      return;
    }
    const formElement = event.currentTarget,
      form = new FormData(formElement),
      historyScore = historyValueForSave(),
      versionScore = Math.max(0, Math.min(100000, Number(form.get("version_score")) || 0)),
      medalCode = String(form.get("medal_code") || "none"),
      currentClearStatus = String(form.get("current_clear_status") || "unplayed"),
      currentMedalCode = String(form.get("current_medal_code") || "none"),
      row = selectedSong;
    try {
      await saveScore(
        row.song_id || row.id,
        row.chart,
        historyScore,
        versionScore,
        medalCode,
        currentClearStatus,
        currentMedalCode,
        state.selectedGameVersion,
      );
      invalidateUserCache();
      Object.assign(row, {
        manual_history_score: historyScore,
        version_score: versionScore,
        score: Math.max(Number(row.official_score) || 0, historyScore, versionScore),
        medal_code: medalCode,
        rank_code: rankFromScore(versionScore, currentMedalCode),
        current_clear_status: currentClearStatus,
        current_medal_code: currentMedalCode,
        source: "manual",
      });
      $("#manualDialog").close();
      formElement.reset();
      updateRankPreview();
      selectedSong = null;
      state.scoreDataDirty = true;
      await refreshAuth(false);
    } catch (error) {
      $("#manualError").textContent = error.message || error;
    }
  });
  $("#scoreList").addEventListener("click", async (event) => {
    const pager = event.target.closest("[data-score-page]");
    if (pager && !pager.disabled) {
      state.scorePage = Number(pager.dataset.scorePage);
      applyFilters(false);
      $("#scoreList").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const button = event.target.closest("[data-edit-score]");
    if (button) await openScoreEditor(button);
  });
  $("#popclassContent").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-edit-score]");
    if (button) await openScoreEditor(button);
  });
  $("#currentMedalPicker").innerHTML = medalPickerHtml("current-medal");
  $("#currentMedalPickerButton").addEventListener("click", () => {
    const picker = $("#currentMedalPicker");
    picker.hidden = !picker.hidden;
    $("#currentMedalPickerButton").setAttribute("aria-expanded", String(!picker.hidden));
    $("#medalPicker").hidden = true;
  });
  $("#currentMedalPicker").addEventListener("click", (event) => {
    const b = event.target.closest("[data-current-medal]");
    if (b) chooseCurrentMedal(b.dataset.currentMedal);
  });
  chooseCurrentMedal("none");
  $("#medalPicker").innerHTML = medalPickerHtml("medal");
  $("#medalPickerButton").addEventListener("click", () => {
    $("#medalPicker").hidden = !$("#medalPicker").hidden;
    $("#currentMedalPicker").hidden = true;
    $("#currentMedalPickerButton").setAttribute("aria-expanded", "false");
  });
  $("#medalPicker").addEventListener("click", (event) => {
    const button = event.target.closest("[data-medal]");
    if (button) chooseMedal(button.dataset.medal);
  });
  chooseMedal("none");
}
