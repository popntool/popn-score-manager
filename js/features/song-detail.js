import { rivalSongScores } from "../api/rivals.js?v=20261231003";
import { lockPageScroll } from "./dialogs.js?v=20261231003";
import { $, escapeHtml } from "../lib/dom.js?v=20261231003";
import { COOL_PERFECT, isCoolPerfect, medalInfo } from "../lib/medals.js?v=20261231003";
import { state } from "../state.js?v=20261231003";

async function openSongDetail(row) {
  $("#songDetailTitle").textContent = `${row.title} / ${row.chart} Lv.${row.level}`;
  const box = $("#songDetailContent"),
    dialog = $("#songDetailDialog"),
    returnScrollY = window.scrollY;
  box.textContent = "ライバルのデータを取得中…";
  dialog.showModal();
  lockPageScroll(returnScrollY);
  try {
    const entries = await rivalSongScores(row.song_id, row.chart);
    const mine = { username: "自分", score: row.score, medal_code: row.medal_code };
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
    const header = `<div class="rival-comparison-labels" aria-hidden="true" style="display:grid;grid-template-columns:minmax(42px,auto) minmax(0,1fr) minmax(88px,auto) 44px;align-items:center;gap:10px;padding:0 12px 2px;color:var(--muted);font-size:.76rem;font-weight:700;"><span>順位</span><span>ユーザー</span><span style="text-align:right;">歴代スコア</span><span style="text-align:center;line-height:1.2;">歴代<br>メダル</span></div>`;
    const items = comparison
      .map((r, index) => {
        const ranked = validScore(r);
        if (ranked && Number(r.score) !== previousScore) {
          rank = index + 1;
          previousScore = Number(r.score);
        }
        const score = r.score == null ? "非公開" : ranked ? Number(r.score).toLocaleString("ja-JP") : "－";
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
        return `<div class="rival-comparison"><span class="rival-position" aria-label="${ranked ? `${rank}位` : "順位なし"}">${ranked ? `${rank}.` : "－"}</span><strong>${escapeHtml(r.username)}</strong><span class="rival-history-score" aria-label="歴代スコア ${escapeHtml(score)}">${score}</span><span class="rival-medal">${medal}</span></div>`;
      })
      .join("");
    box.innerHTML = header + items;
  } catch (e) {
    box.textContent = e.message || String(e);
  }
}

export function initSongDetail() {
  for (const id of ["#scoreList", "#popclassContent"])
    $(id).addEventListener("click", (event) => {
      if (event.target.closest("button,a,select,input")) return;
      const card = event.target.closest(".score-card-v300");
      if (!card) return;
      const edit = card.querySelector("[data-edit-score]");
      const row = state.scores.find((x) => String(x.id) === edit?.dataset.editScore);
      if (row) openSongDetail(row);
    });
}
