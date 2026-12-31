// Medal codes, labels and images. Every screen and share image uses these definitions.
const IMAGE_BASE = "https://eacache.s.konaminet.jp/game/popn/popn29/images/p/";

export const COOL_PERFECT = { label: "COOL PERFECT", url: "./assets/cool-perfect.png" };
export const isCoolPerfect = (score) => Number(score) === 100000;
export const MEDALS = [
  ["none", "－", ""],
  ["perfect", "PERFECT", "perfect_00.png"],
  ["fc_1_5", "FC・GOOD 1～5", "full_combo_00.png"],
  ["fc_6_20", "FC・GOOD 6～20", "full_combo_01.png"],
  ["fc_21_plus", "FC・GOOD 21以上", "full_combo_02.png"],
  ["clear_bad_1_5", "クリア・BAD 1～5", "bad_00.png"],
  ["clear_bad_6_20", "クリア・BAD 6～20", "bad_01.png"],
  ["clear_bad_21_plus", "クリア・BAD 21以上", "bad_02.png"],
  ["long_off", "ロングオフ", "long_off.png"],
  ["easy", "EASYクリア", "easy.png"],
  ["failed_15_16", "FAILED・15～16粒", "groove_00.png"],
  ["failed_12_14", "FAILED・12～14粒", "groove_01.png"],
  ["failed_0_11", "FAILED・11粒以下", "groove_02.png"],
];

// One-letter codes used by the official site and old records.
const MEDAL_ALIASES = {
  a: "perfect",
  b: "fc_1_5",
  c: "fc_6_20",
  d: "fc_21_plus",
  e: "clear_bad_1_5",
  f: "clear_bad_6_20",
  g: "clear_bad_21_plus",
  k: "easy",
  h: "failed_15_16",
  l: "failed_15_16",
  i: "failed_12_14",
  m: "failed_12_14",
  j: "failed_0_11",
  n: "failed_0_11",
};

const MEDAL_BY_CLEAR_STATUS = {
  perfect: "perfect",
  full_combo: "fc_21_plus",
  clear: "clear_bad_21_plus",
  easy: "easy",
  long_off: "long_off",
  failed: "failed_0_11",
};

// Best first; "none" is last.
const MEDAL_ORDER = MEDALS.map(([code]) => code).filter((code) => code !== "none");

export function canonicalMedalCode(code) {
  const raw = String(code || "none").toLowerCase();
  return MEDAL_ALIASES[raw] || raw;
}

// The same medal can be stored under an old and a new code.
export const isSameMedal = (a, b) => canonicalMedalCode(a) === canonicalMedalCode(b);

export function medalInfo(code) {
  const key = canonicalMedalCode(code),
    medal = MEDALS.find(([value]) => value === key);
  if (medal) return { label: medal[1], url: medal[2] ? `${IMAGE_BASE}howto/more/${medal[2]}` : "" };
  return { label: key.toUpperCase(), url: `${IMAGE_BASE}common/medal/meda_big_${key}.png` };
}

export function medalOrder(code) {
  const key = canonicalMedalCode(code),
    index = MEDAL_ORDER.indexOf(key);
  if (index >= 0) return index;
  return key === "none" ? MEDAL_ORDER.length : MEDAL_ORDER.length + 1;
}

export const isFailedMedal = (code) => canonicalMedalCode(code).startsWith("failed_");
const isClearedMedal = (code) =>
  !["none", "easy", "long_off"].includes(canonicalMedalCode(code)) && !isFailedMedal(code);

export function clearStatusFromMedal(code) {
  if (code === "none") return "unplayed";
  if (code === "perfect" || code === "easy" || code === "long_off") return code;
  if (code.startsWith("fc_")) return "full_combo";
  if (code.startsWith("clear_bad_")) return "clear";
  return "failed";
}

export const medalFromClearStatus = (status) => MEDAL_BY_CLEAR_STATUS[status] || "none";
// Songs released in the current version have no separate record: the all-time medal is the current one.
export function currentMedalForNewSong(row) {
  if (!row?.version_is_current || row.release_is_current === false) return row;
  const code = canonicalMedalCode(row.medal_code);
  if (code === "none" || !MEDAL_ORDER.includes(code)) return row;
  return { ...row, current_medal_code: code, current_clear_status: clearStatusFromMedal(code) };
}

// Current-version medal for the score list: falls back to the clear status when no medal is stored.
export function currentMedalCode(row) {
  const code = String(row?.current_medal_code || "none").toLowerCase();
  if (code !== "none") return code;
  return medalFromClearStatus(String(row?.current_clear_status || "unplayed").toLowerCase());
}

// Current-version medal for share images and update histories: a stored "none" stays "none".
export function storedCurrentMedalCode(row) {
  if (row.current_medal_code) return row.current_medal_code;
  if (row.current_clear_status === "failed" && !(Number(row.version_score) > 0)) return "none";
  return medalFromClearStatus(row.current_clear_status);
}

export const isNoPlay = (row) =>
  Number(row.score) <= 0 && Number(row.version_score) <= 0 && canonicalMedalCode(row.medal_code) === "none";

const CLEAR_GROUPS = [
  ["cool-perfect", "COOL", ["cool_perfect"]],
  ["perfect", "PERFECT", ["perfect"]],
  ["full-combo", "FC", ["full_combo"]],
  ["clear", "CLEAR", ["clear"]],
  ["easy", "EASY", ["easy", "long_off"]],
  ["failed", "FAILED", ["failed"]],
];

// All-time medals counted in wider groups. Groups without a chart are left out.
// With `everyChart` the charts without a medal and the unplayed ones follow, so the counts add up to all rows.
export function clearGroups(rows, everyChart = false) {
  const counts = {};
  for (const row of rows) {
    if (isNoPlay(row)) continue;
    const code = canonicalMedalCode(row.medal_code);
    if (code === "none" && !isCoolPerfect(row.score)) continue;
    const status = isCoolPerfect(row.score) ? "cool_perfect" : clearStatusFromMedal(code);
    counts[status] = (counts[status] || 0) + 1;
  }
  const groups = CLEAR_GROUPS.map(([key, label, statuses]) => ({
    key,
    label,
    count: statuses.reduce((sum, status) => sum + (counts[status] || 0), 0),
  }));
  if (everyChart) {
    const withMedal = groups.reduce((sum, { count }) => sum + count, 0),
      unplayed = rows.filter(isNoPlay).length;
    groups.push(
      { key: "no-medal", label: "NO MEDAL", count: rows.length - withMedal - unplayed },
      { key: "no-play", label: "NO PLAY", count: unplayed },
    );
  }
  return groups.filter(({ count }) => count);
}

// All-time medal counts in display order: COOL PERFECT, each medal, no medal, NO PLAY.
// Every chart is counted once: a COOL PERFECT never counts under its stored medal.
export function medalStats(rows) {
  const played = rows.filter((row) => !isNoPlay(row)),
    others = played.filter((row) => !isCoolPerfect(row.score)),
    countOf = (code) => others.filter((row) => canonicalMedalCode(row.medal_code) === code).length;
  return [
    { type: "cool", ...COOL_PERFECT, count: played.length - others.length },
    ...MEDAL_ORDER.map((code) => ({
      type: "image",
      ...medalInfo(code),
      count: countOf(code),
    })),
    { type: "dash", count: countOf("none") },
    { type: "no-play", count: rows.length - played.length },
  ];
}

export function clearCounts(rows) {
  const played = rows.filter((row) => !isNoPlay(row)),
    cleared = played.filter((row) => isCoolPerfect(row.score) || isClearedMedal(row.medal_code)).length;
  return { played: played.length, cleared };
}
