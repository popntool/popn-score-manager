import { canonicalMedalCode, isCoolPerfect, isFailedMedal } from "./medals.js?v=20261231026";

// The formula ALM4GEST worked out from many players' records: https://alm4gest.com/docs/popn-class.html
const CLEAR_BONUS = { perfect: 21250, full_combo: 17500, clear: 12500, long_off: 10000, easy: 6250 };
const LEVEL_FACTOR = 3750;
// Level 50, 100000 points, PERFECT: worth 200.
const FULL_BASE = 50 * (LEVEL_FACTOR * 50 + CLEAR_BONUS.perfect + 50000);
const CURRENT_SONGS = 20,
  OTHER_SONGS = 40;

// The official site shows easy and long-off clears of this version as failed. When the record is also
// the all-time one, or the song is new, the all-time medal tells them apart.
function classClearStatus(row) {
  if (isCoolPerfect(row?.version_score)) return "perfect";
  const status = String(row?.current_clear_status || "failed").toLowerCase();
  if (status !== "failed") return status;
  const medal = canonicalMedalCode(row?.medal_code),
    isSameRecord = row?.version_is_current || Number(row?.score) === Number(row?.version_score);
  return isSameRecord && (medal === "easy" || medal === "long_off") ? medal : status;
}

// A chart's own value, in hundredths rounded down. Below 50000 points it is 0.
export function songPopClass(row) {
  const n = Math.min(100000, Number(row?.version_score) || 0),
    level = Math.max(0, Number(row?.level) || 0),
    clearStatus = classClearStatus(row);
  if (n < 50000 || clearStatus === "unplayed") return 0;
  const base = level * (LEVEL_FACTOR * level + (CLEAR_BONUS[clearStatus] || 0) + n - 50000);
  return Math.floor((base * 200 * 100) / FULL_BASE) / 100;
}

export function popClassSelection(rows) {
  const mapped = rows.map((row) => ({ ...row, pop_class: songPopClass(row) })).filter((row) => row.pop_class > 0),
    sort = (a, b) =>
      b.pop_class - a.pop_class ||
      Number(b.version_score || 0) - Number(a.version_score || 0) ||
      String(a.title || "").localeCompare(String(b.title || ""), "ja"),
    current = mapped
      .filter((row) => row.version_is_current)
      .sort(sort)
      .slice(0, CURRENT_SONGS),
    other = mapped
      .filter((row) => !row.version_is_current)
      .sort(sort)
      .slice(0, OTHER_SONGS),
    hundredths = [...current, ...other].reduce((sum, row) => sum + Math.round(row.pop_class * 100), 0),
    total = Math.floor(hundredths / (CURRENT_SONGS + OTHER_SONGS)) / 100;
  return { current, other, total };
}

// Best first: rank and the lowest score that earns it.
const RANK_THRESHOLDS = [
  ["S+", 99000],
  ["S", 98000],
  ["AAA", 95000],
  ["AA+", 93000],
  ["AA", 90000],
  ["A+", 86000],
  ["A", 82000],
  ["B+", 77000],
  ["B", 72000],
  ["C", 62000],
  ["D", 50000],
  ["E", 0],
];

export function rankFromScore(score, medalCode = "none") {
  const n = Math.max(0, Math.min(100000, Number(score) || 0)),
    medal = String(medalCode || "none").toLowerCase(),
    cleared = medal !== "none" && !isFailedMedal(medal);
  const result = RANK_THRESHOLDS.find(([, from]) => n >= from)[0];
  return !cleared && ["S+", "S", "AAA", "AA+", "AA"].includes(result) ? "A+" : result;
}

// Distance to the next rank. An uncleared score stops at A+ however high it is.
export function rankProgress(score, medalCode) {
  const n = Math.max(0, Math.min(100000, Number(score) || 0)),
    rank = rankFromScore(n, medalCode),
    byScore = RANK_THRESHOLDS.findIndex(([, from]) => n >= from);
  if (rank !== RANK_THRESHOLDS[byScore][0])
    return { from: rank, to: RANK_THRESHOLDS[byScore][0], percent: 100, remaining: 0, needsClear: true };
  if (byScore === 0) return { from: rank, to: "", percent: 100, remaining: 0, needsClear: false };
  const start = RANK_THRESHOLDS[byScore][1],
    [to, target] = RANK_THRESHOLDS[byScore - 1];
  return {
    from: rank,
    to,
    percent: Math.floor(((n - start) / (target - start)) * 100),
    remaining: target - n,
    needsClear: false,
  };
}

export const RANKS = RANK_THRESHOLDS.map(([rank]) => rank);

export const rankImageUrl = (rank) => `./assets/ranks/${rank.replace("+", "plus").toLowerCase()}.png`;
