import { rivalSongScores } from "../api/rivals.js?v=20270101005";
import { lockPageScroll } from "./dialogs.js?v=20270101005";
import { rivalComparison } from "./rival-comparison.js?v=20270101005";
import { songHero, songRecords } from "./song-card.js?v=20270101005";
import { $, escapeHtml } from "../lib/dom.js?v=20270101005";
import { state } from "../state.js?v=20270101005";

async function openSongDetail(row) {
  $("#songDetailHero").innerHTML =
    songHero(row) +
    `<p class="song-meta">${[row.artist, row.version_name, `Wiki難易度 ${row.wiki_difficulty_text || "未設定"}`]
      .filter(Boolean)
      .map((text) => `<span>${escapeHtml(text)}</span>`)
      .join("")}</p>` +
    songRecords(row);
  $("#songDetailEdit").dataset.editScore = row.id;
  const box = $("#songDetailContent"),
    dialog = $("#songDetailDialog"),
    returnScrollY = window.scrollY;
  box.textContent = "ライバルのデータを取得中…";
  dialog.showModal();
  lockPageScroll(returnScrollY);
  try {
    const entries = await rivalSongScores(row.song_id, row.chart);
    box.innerHTML = rivalComparison({ username: "自分", score: row.score, medal_code: row.medal_code }, entries);
  } catch (e) {
    box.textContent = e.message || String(e);
  }
}

export function initSongDetail() {
  for (const id of ["#scoreList", "#popclassContent"])
    $(id).addEventListener("click", (event) => {
      const id = event.target.closest("[data-open-song]")?.dataset.openSong,
        row = id && state.scores.find((x) => String(x.id) === id);
      if (row) openSongDetail(row);
    });
}
