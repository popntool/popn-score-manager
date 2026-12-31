// Sample screens of the introduction shown before login. They use the markup of the real screens, so they follow the
// current design and theme. Drawn for guests only: signed-in users download none of these images.
import { medalBarHtml } from "./score-list.js?v=20261231022";
import { songCard, songHero } from "./song-card.js?v=20261231022";
import { rivalComparison } from "./rival-comparison.js?v=20261231022";
import { syncUpdateCard } from "./sync-results.js?v=20261231022";
import { $ } from "../lib/dom.js?v=20261231022";
import { clearStatusFromMedal } from "../lib/medals.js?v=20261231022";

// Sample records. Never put a player name here: anyone can open this page.
const song = (title, genre, level, banner, medal, score, currentMedal = medal, currentScore = score) => ({
  id: "",
  title,
  genre,
  level,
  chart: "EX",
  banner_url: `./assets/song-banners/${banner}.png`,
  medal_code: medal,
  score,
  current_medal_code: currentMedal,
  current_clear_status: clearStatusFromMedal(currentMedal),
  version_score: currentScore,
});
const LIST = [
  song("青天ノ霹レキ", "J-サイバーデジロック", 48, "ba00e37b15bd52b2436d6e557884365cc05b0f34176abae2dc832593253dd527", "clear_bad_6_20", 93213, "clear_bad_21_plus", 93026),
  song("恋愛観測", "ハッピーラブゲイザー", 44, "8e9931e3a4d34eaf8f19fa0cbe3a07641fbbdb0c012390baac9139902c59673a", "fc_6_20", 96235, "fc_21_plus", 95989),
  song("僕の気持ちを描く", "ブランニューキャンバス", 40, "475388d7574d3a5397e8a784acf0c2168a36cfd24dbfc2c038d602a3e28e6bc6", "perfect", 98885, "perfect", 98277),
];
const MEDAL_GROUPS = [
  { key: "perfect", label: "PERFECT", count: 66 },
  { key: "full-combo", label: "FC", count: 135 },
  { key: "clear", label: "CLEAR", count: 1350 },
  { key: "easy", label: "EASY", count: 2 },
  { key: "failed", label: "FAILED", count: 17 },
];
// The previous records are invented.
const SYNCED = [
  {
    ...song("祭囃子", "おてんばダンス", 46, "263bdf7f54c15e4233a71e64ba4829d5957fc61177318414c944469c6af47f22", "clear_bad_6_20", 96419),
    currentScoreChanged: true,
    currentMedalChanged: true,
    historyScoreChanged: true,
    oldVersionScore: 94870,
    newVersionScore: 96419,
    oldCurrentMedal: "clear_bad_21_plus",
    oldHistoryScore: 95204,
    newHistoryScore: 96419,
    oldHistoryMedal: "clear_bad_21_plus",
    newHistoryMedal: "clear_bad_6_20",
  },
  {
    ...song("smile", "エレポップ", 47, "df3ee4692b4bad6ea062b2728bed7229e7d5bce450b1d03bc27e1a08b72dd532", "clear_bad_6_20", 92241, "clear_bad_21_plus", 92157),
    currentScoreChanged: true,
    oldVersionScore: 91320,
    newVersionScore: 92157,
    oldCurrentMedal: "clear_bad_21_plus",
  },
];
const PSR_TARGETS = [
  song("ちくたく²ちく²ぱ", "デンパズルビート", 48, "5ed99a2b7adaca759c260fa8ccb1fa281ffaa09603568689c0e5540bca233d4a", "clear_bad_21_plus", 92016),
  song("初音ミクの消失", "初音ミクの消失", 48, "f2cbf204d8e428a05449103af0795d32b786a215cb969110ea2e7eb2e192639f", "clear_bad_21_plus", 90117),
];
const COMPARED = song("夜虹", "サーキュラーシンフォニカ", 48, "7d82af0d6ac045999968bad887faa1a89f46e199d55f7f318c9b60904a03eead", "clear_bad_21_plus", 88428);
const RIVALS = [
  { username: "ライバルA", score: 90215, medal_code: "clear_bad_6_20" },
  { username: "ライバルB", score: 85740, medal_code: "easy" },
];

const rating = (label, value) => `<span class="player-rating"><small>${label}</small><strong>${value}</strong></span>`;
const rows = (cards) => `<div class="site-intro-rows">${cards.join("")}</div>`;
const shareImage = (theme) =>
  `<img class="site-intro-image is-${theme}" src="./assets/intro/psr-${theme}-20261231.webp" width="1000" height="1102" alt="" loading="lazy">`;

const FIGURES = {
  list: () => `<div class="medal-bar">${medalBarHtml(MEDAL_GROUPS)}</div>${rows(LIST.map(songCard))}`,
  sync: () => `<div class="sync-update-list">${SYNCED.map(syncUpdateCard).join("")}</div>`,
  psr: () =>
    `<div class="player-ratings">${rating("PSR", "172.50")}${rating("ポップンクラス", "167.19")}</div><div class="psr-tabs"><button type="button" aria-selected="true">新曲枠<span>20/20曲</span></button><button type="button">旧曲枠<span>40/40曲</span></button></div>${rows(PSR_TARGETS.map(songCard))}`,
  rivals: () =>
    songHero(COMPARED) +
    rivalComparison({ username: "自分", score: COMPARED.score, medal_code: COMPARED.medal_code }, RIVALS),
  image: () => shareImage("light") + shareImage("dark"),
};

export function renderSiteIntro() {
  if ($("[data-intro-figure]").hasChildNodes()) return;
  for (const figure of document.querySelectorAll("[data-intro-figure]"))
    figure.innerHTML = FIGURES[figure.dataset.introFigure]();
}
