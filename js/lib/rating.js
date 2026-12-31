import { isFailedMedal } from "./medals.js?v=20261231003";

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

export function rankFromScore(score, medalCode = "none") {
  const n = Math.max(0, Math.min(100000, Number(score) || 0)),
    medal = String(medalCode || "none").toLowerCase(),
    cleared = medal !== "none" && !isFailedMedal(medal);
  let result;
  if (n >= 99000) result = "S+";
  else if (n >= 98000) result = "S";
  else if (n >= 95000) result = "AAA";
  else if (n >= 93000) result = "AA+";
  else if (n >= 90000) result = "AA";
  else if (n >= 86000) result = "A+";
  else if (n >= 82000) result = "A";
  else if (n >= 77000) result = "B+";
  else if (n >= 72000) result = "B";
  else if (n >= 62000) result = "C";
  else if (n >= 50000) result = "D";
  else result = "E";
  return !cleared && ["S+", "S", "AAA", "AA+", "AA"].includes(result) ? "A+" : result;
}

// Best first.
export const RANKS = ["S+", "S", "AAA", "AA+", "AA", "A+", "A", "B+", "B", "C", "D", "E"];

export const rankImageUrl = (rank) => `./assets/ranks/${rank.replace("+", "plus").toLowerCase()}.png`;
