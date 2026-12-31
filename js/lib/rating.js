import { isFailedMedal } from "./medals.js?v=20261231014";

const truncate2 = (value) => Math.floor((Number(value) || 0) * 100 + Number.EPSILON) / 100;
export function songPopClass(row, score = row?.version_score, currentClearStatus = row?.current_clear_status) {
  const n = Math.max(0, Math.min(100000, Number(score) || 0)),
    level = Math.max(0, Number(row?.level) || 0),
    status = String(currentClearStatus || "failed").toLowerCase();
  if (status === "unplayed") return 0;
  const bonus =
    status === "perfect"
      ? 3000
      : status === "full_combo"
        ? 2000
        : status === "clear"
          ? 1000
          : status === "long_off"
            ? 300
            : status === "easy"
              ? 200
              : 0;
  return truncate2(((level * level * n) / 6000 + bonus) / 200);
}

export function popClassSelection(rows) {
  const mapped = rows
      .filter(
        (row) =>
          Number(row.version_score) > 0 && String(row.current_clear_status || "failed").toLowerCase() !== "unplayed",
      )
      .map((row) => ({ ...row, pop_class: songPopClass(row) })),
    sort = (a, b) =>
      b.pop_class - a.pop_class ||
      Number(b.version_score || 0) - Number(a.version_score || 0) ||
      String(a.title || "").localeCompare(String(b.title || ""), "ja"),
    current = mapped
      .filter((row) => row.version_is_current)
      .sort(sort)
      .slice(0, 20),
    other = mapped
      .filter((row) => !row.version_is_current)
      .sort(sort)
      .slice(0, 40),
    hundredths = [...current, ...other].reduce((sum, row) => sum + Math.round(row.pop_class * 100), 0),
    total = Math.floor(hundredths / 60) / 100;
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
