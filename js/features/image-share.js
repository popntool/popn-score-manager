import { currentUser } from "../api/auth.js?v=20261231021";
import { fillBannerWall } from "./random-banners.js?v=20261231021";
import { shareLevelMedalImage } from "../images/level-medals.js?v=20261231021";
import { shareMedalDistributionImage } from "../images/medal-distribution.js?v=20261231021";
import { sharePopClassImage } from "../images/psr.js?v=20261231021";
import { $ } from "../lib/dom.js?v=20261231021";
import { popClassSelection } from "../lib/rating.js?v=20261231021";
import { state } from "../state.js?v=20261231021";

function populateShareLevels() {
  const select = $("#shareLevelSelect"),
    start = $("#shareRangeStartSelect"),
    end = $("#shareRangeEndSelect"),
    levels = [...new Set(state.scores.map((x) => Number(x.level)).filter(Boolean))].sort((a, b) => b - a),
    current = select.value,
    currentStart = start?.value,
    currentEnd = end?.value,
    options = levels.map((level) => `<option value="${level}">Lv.${level}</option>`).join("");
  select.innerHTML = options;
  if (start) start.innerHTML = options;
  if (end) end.innerHTML = options;
  if (levels.includes(Number(current))) select.value = current;
  if (start && levels.includes(Number(currentStart))) start.value = currentStart;
  if (end && levels.includes(Number(currentEnd))) end.value = currentEnd;
  if (start && end && !currentStart && !currentEnd && levels.length) {
    start.value = String(Math.max(...levels));
    end.value = String(Math.min(...levels));
  }
}

export async function runImageShare(button, task) {
  const status = $("#imageShareStatus"),
    original = button.textContent,
    hasIcon = Boolean(button.querySelector("svg"));
  button.disabled = true;
  if (!hasIcon) button.textContent = "画像を作成中…";
  status.textContent = "バナー画像などを読み込んでいます。";
  try {
    const result = await task();
    status.textContent =
      result === "downloaded"
        ? "共有機能が使えないため、画像を保存しました。"
        : result === "cancelled"
          ? "共有をキャンセルしました。"
          : "共有画面を開きました。";
  } catch (error) {
    status.textContent = "";
    alert(`画像を共有できませんでした：${error.message || error}`);
  } finally {
    button.disabled = false;
    if (!hasIcon) button.textContent = original;
  }
}

// The top of each choice shows the banners that will be on the image.
// Six cover it; a level with fewer songs repeats them.
function bannersOf(rows) {
  const urls = [...new Set(rows.map((row) => row.banner_url).filter(Boolean))].slice(0, 6);
  return urls.length ? Array.from({ length: 6 }, (_, index) => urls[index % urls.length]) : [];
}
const songsBetween = (low, high) =>
  state.scores
    .filter((row) => Number(row.level) >= low && Number(row.level) <= high)
    .sort((a, b) => Number(b.score) - Number(a.score));

function fillLevelCover() {
  const level = Number($("#shareLevelSelect").value);
  $("#shareLevelFigure").textContent = level || "－";
  fillBannerWall($("#shareLevelWall"), bannersOf(songsBetween(level, level)));
}
function fillRangeCover() {
  const ends = [Number($("#shareRangeStartSelect").value), Number($("#shareRangeEndSelect").value)],
    [low, high] = [Math.min(...ends), Math.max(...ends)];
  $("#shareRangeFigure").textContent = low === high ? low : `${low}–${high}`;
  fillBannerWall($("#shareRangeWall"), bannersOf(songsBetween(low, high)));
}
function fillShareCovers() {
  const { current, other, total } = popClassSelection(state.scores);
  $("#sharePsrFigure").textContent = total.toFixed(2);
  fillBannerWall($("#sharePsrWall"), bannersOf([...current, ...other].sort((a, b) => b.pop_class - a.pop_class)));
  fillLevelCover();
  fillRangeCover();
}

export function initImageShare() {
  $("#shareLevelSelect").addEventListener("change", fillLevelCover);
  $("#shareRangeStartSelect").addEventListener("change", fillRangeCover);
  $("#shareRangeEndSelect").addEventListener("change", fillRangeCover);
  $("#imageShareButton").addEventListener("click", async () => {
    if (!(await currentUser())) {
      alert("画像共有を利用するにはログインしてください。");
      return;
    }
    populateShareLevels();
    fillShareCovers();
    $("#imageShareStatus").textContent = "";
    $("#menuDialog").close();
    $("#imageShareDialog").showModal();
  });
  $("#sharePopClassButton").addEventListener("click", (event) =>
    runImageShare(event.currentTarget, () =>
      sharePopClassImage(state.scores, $("#playerName").textContent, state.officialPopnClass),
    ),
  );
  $("#shareLevelButton").addEventListener("click", (event) =>
    runImageShare(event.currentTarget, () =>
      shareLevelMedalImage(state.scores, $("#shareLevelSelect").value, $("#playerName").textContent),
    ),
  );
  $("#shareDistributionButton").addEventListener("click", (event) =>
    runImageShare(event.currentTarget, () =>
      shareMedalDistributionImage(
        state.scores,
        $("#shareRangeStartSelect").value,
        $("#shareRangeEndSelect").value,
        $("#playerName").textContent,
      ),
    ),
  );
}
