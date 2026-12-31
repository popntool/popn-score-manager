import { currentUser } from "../api/auth.js?v=20261231026";
import { saveScore } from "../api/scores.js?v=20261231026";
import { invalidateUserCache } from "../api/users.js?v=20261231026";
import { applyFilters } from "./score-filters.js?v=20261231026";
import { gaugeHtml, isUnplayed, medalHtml, rankHtml, songHero } from "./song-card.js?v=20261231026";
import { $ } from "../lib/dom.js?v=20261231026";
import {
  MEDALS,
  clearStatusFromMedal,
  currentMedalCode,
  currentMedalForNewSong,
  isCoolPerfect,
  medalFromClearStatus,
  medalInfo,
} from "../lib/medals.js?v=20261231026";
import { rankFromScore, songPopClass } from "../lib/rating.js?v=20261231026";
import { refreshAuth } from "../session.js?v=20261231026";
import { state } from "../state.js?v=20261231026";

const MAX_SCORE = 100000;
const KINDS = {
  history: { label: "歴代", input: "#manualHistoryScore", summary: "#manualHistorySummary" },
  current: { label: "今作", input: "#manualScoreInput", summary: "#manualCurrentSummary" },
};

let selectedSong = null;
// The record shown in the score field and the medal grid.
let editedKind = "current";

const scoreOf = (kind) => Math.max(0, Number($(KINDS[kind].input).value) || 0);
function recordOf(kind) {
  if (kind === "history")
    return { score: scoreOf(kind), code: String($("#manualForm [name=medal_code]").value || "none").toLowerCase() };
  return {
    score: scoreOf(kind),
    code: currentMedalCode({
      current_clear_status: $("#manualCurrentClearStatus").value,
      current_medal_code: $("#manualCurrentMedal").value,
    }),
  };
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

function renderEditor() {
  for (const [kind, { label, input, summary }] of Object.entries(KINDS)) {
    const record = recordOf(kind),
      active = kind === editedKind;
    $(summary).innerHTML = isUnplayed(record)
      ? '<span class="card-no-play">NO PLAY</span>'
      : `${medalHtml(record)}${rankHtml(record)}<strong>${record.score}</strong>`;
    $(`[data-edit-kind="${kind}"]`).setAttribute("aria-pressed", String(active));
    $(input).hidden = !active;
    if (!active) continue;
    // A full score is always COOL PERFECT, whichever medal is stored.
    const cool = isCoolPerfect(record.score);
    $("#manualScoreLabel").textContent = `${label}のスコア`;
    $("#manualMedalLabel").textContent = `${label}のメダル`;
    $("#manualMedalName").textContent = cool ? "COOL PERFECT（100000点で自動）" : medalInfo(record.code).label;
    $("#manualGauge").innerHTML = gaugeHtml(record);
    for (const button of $("#manualMedals").children) {
      button.setAttribute("aria-pressed", String(!cool && button.dataset.medal === record.code));
      button.disabled = cool;
    }
  }
  $("#manualPopClass").textContent = selectedSong
    ? songPopClass({
        ...selectedSong,
        score: Math.max(scoreOf("history"), scoreOf("current")),
        version_score: scoreOf("current"),
        medal_code: recordOf("history").code,
        current_clear_status: $("#manualCurrentClearStatus").value,
      }).toFixed(2)
    : "－";
}

function editKind(kind) {
  editedKind = kind;
  renderEditor();
}

async function openScoreEditor(button) {
  if (!(await currentUser())) {
    alert("スコアを登録するにはログインしてください。");
    return;
  }
  const row = state.scores.find((x) => String(x.id) === button.dataset.editScore);
  if (!row) return;
  selectedSong = row;
  $("#manualHero").innerHTML = songHero(row);
  setHistoryInput(row);
  $("#manualScoreInput").value = row.version_score || "";
  const displayRow = currentMedalForNewSong(row);
  setHistoryMedal(row.medal_code);
  setCurrentMedal(displayRow.current_medal_code || "none", displayRow.current_clear_status);
  $("#manualError").textContent = "";
  editKind("current");
  $("#manualDialog").showModal();
}

function setHistoryMedal(code) {
  $("#manualForm [name=medal_code]").value = code || "none";
}

// Current medals are chosen from the same grid as all-time medals, but are stored separately.
function setCurrentMedal(code, status = "unplayed") {
  const selected = MEDALS.some(([value]) => value === code) ? code : medalFromClearStatus(status);
  $("#manualCurrentMedal").value = selected;
  $("#manualCurrentClearStatus").value = clearStatusFromMedal(selected);
}

function chooseMedal(code) {
  // Songs new in the current version have one medal for both records.
  const both = selectedSong?.version_is_current && state.selectedGameVersion?.is_current;
  if (both || editedKind === "history") setHistoryMedal(code);
  if (both || editedKind === "current") setCurrentMedal(code);
  renderEditor();
}

// Display order of the medal pickers: "none" goes last.
export const PICKER_MEDALS = [
  ...MEDALS.filter(([code]) => code !== "none"),
  ...MEDALS.filter(([code]) => code === "none"),
];

export const EMPTY_OPTION = '<span class="compact-medal-empty" aria-hidden="true">－</span>';
export function initScoreEditor() {
  for (const { input } of Object.values(KINDS)) {
    $(input).addEventListener("input", renderEditor);
    // Typing replaces the old score at once.
    $(input).addEventListener("focus", (event) => event.currentTarget.select());
  }
  document
    .querySelectorAll("[data-edit-kind]")
    .forEach((button) => button.addEventListener("click", () => editKind(button.dataset.editKind)));
  $("#manualForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selectedSong) {
      $("#manualError").textContent = "曲マスターから譜面を選択してください。";
      return;
    }
    const tooHigh = Object.keys(KINDS).find((kind) => scoreOf(kind) > MAX_SCORE);
    if (tooHigh) {
      editKind(tooHigh);
      $("#manualError").textContent = `${KINDS[tooHigh].label}のスコアは100000以下で入力してください。`;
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
      selectedSong = null;
      state.scoreDataDirty = true;
      await refreshAuth(false);
    } catch (error) {
      $("#manualError").textContent = error.message || error;
    }
  });
  $("#scoreList").addEventListener("click", (event) => {
    const pager = event.target.closest("[data-score-page]");
    if (pager && !pager.disabled) {
      state.scorePage = Number(pager.dataset.scorePage);
      applyFilters(false);
      $("#scoreList").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  $("#songDetailEdit").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    $("#songDetailDialog").close();
    await openScoreEditor(button);
  });
  $("#manualMedals").innerHTML = PICKER_MEDALS.map(
    ([code, label, file]) =>
      `<button type="button" data-medal="${code}" aria-label="${label}" title="${label}">${file ? `<img src="${medalInfo(code).url}" alt="">` : "メダルなし"}</button>`,
  ).join("");
  $("#manualMedals").addEventListener("click", (event) => {
    const button = event.target.closest("[data-medal]");
    if (button) chooseMedal(button.dataset.medal);
  });
}
