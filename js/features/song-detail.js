import { rivalSongScores } from "../api/rivals.js?v=20261231017";
import { lockPageScroll } from "./dialogs.js?v=20261231017";
import { songHero, songRecords } from "./song-card.js?v=20261231017";
import { $, escapeHtml } from "../lib/dom.js?v=20261231017";
import { COOL_PERFECT, isCoolPerfect, medalInfo } from "../lib/medals.js?v=20261231017";
import { state } from "../state.js?v=20261231017";

// The user and the rivals in order of their all-time score.
export function rivalComparison(mine, entries) {
  // Non-public scores and unplayed scores have no rank and appear after ranked entries.
  const comparison = [mine, ...entries].map((entry, index) => ({ ...entry, originalIndex: index }));
  const validScore = (entry) =>
    entry.score !== null &&
    entry.score !== undefined &&
    entry.score !== "" &&
    Number.isFinite(Number(entry.score)) &&
    Number(entry.score) > 0;
  comparison.sort((a, b) => {
    const aValid = validScore(a),
      bValid = validScore(b);
    if (aValid !== bValid) return aValid ? -1 : 1;
    if (aValid && bValid) {
      const difference = Number(b.score) - Number(a.score);
      if (difference) return difference;
    }
    return a.originalIndex - b.originalIndex;
  });
  let previousScore = null,
    rank = 0;
  const header = `<div class="rival-comparison-labels" aria-hidden="true"><span>順位</span><span>ユーザー</span><span>歴代スコア</span><span>メダル</span></div>`;
  const items = comparison
    .map((r, index) => {
      const ranked = validScore(r);
      if (ranked && Number(r.score) !== previousScore) {
        rank = index + 1;
        previousScore = Number(r.score);
      }
      const score = r.score == null ? '<span class="rival-medal-private">非公開</span>' : ranked ? Number(r.score).toLocaleString("ja-JP") : "－";
      const info = r.medal_code == null ? null : medalInfo(r.medal_code);
      const medal =
        info == null
          ? '<span class="rival-medal-private">非公開</span>'
          : r.medal_code === "none"
            ? '<span class="rival-medal-private">－</span>'
            : isCoolPerfect(r.score)
              ? `<img src="${COOL_PERFECT.url}" alt="COOL PERFECT" title="COOL PERFECT">`
              : info.url
                ? `<img src="${escapeHtml(info.url)}" alt="${escapeHtml(info.label)}" title="${escapeHtml(info.label)}">`
                : `<span class="rival-medal-private">${escapeHtml(info.label)}</span>`;
      return `<div class="rival-comparison${r.originalIndex === 0 ? " is-me" : ""}"><span class="rival-position" aria-label="${ranked ? `${rank}位` : "順位なし"}">${ranked ? rank : "－"}</span><strong>${escapeHtml(r.username)}</strong><span class="rival-history-score" aria-label="歴代スコア ${r.score == null ? "非公開" : score}">${score}</span><span class="rival-medal">${medal}</span></div>`;
    })
    .join("");
  return header + items;
}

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
