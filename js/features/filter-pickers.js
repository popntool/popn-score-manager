import { EMPTY_OPTION, PICKER_MEDALS } from "./score-editor.js?v=20270101001";
import { $ } from "../lib/dom.js?v=20270101001";
import { COOL_PERFECT, medalInfo } from "../lib/medals.js?v=20270101001";
import { RANKS, rankImageUrl } from "../lib/rating.js?v=20270101001";

// [value, name, image URL]
const MEDAL_FILTER_OPTIONS = [
  ["ALL", "全メダル", ""],
  ["cool_perfect", COOL_PERFECT.label, COOL_PERFECT.url],
  ...PICKER_MEDALS.map(([code, name]) => [code, name, medalInfo(code).url]),
];

// Keep the palette at document level: a nested grid/panel can paint over or clip
// descendants even when their z-index is large (notably on mobile Safari).
const filterPickers = new Set();
const selectByInput = new Map();

// Sets a medal/rank filter without applying it; unknown values become "ALL".
export const setFilterPicker = (inputId, value) => selectByInput.get(inputId)?.(value);

function closeFilterPickers() {
  for (const { picker, close } of filterPickers) if (!picker.hidden) close();
}

// `kind` is "medal" or "rank": options carry data-filter-<kind>.
function setupFilterPicker(kind, options, { inputId, buttonId, pickerId, description }) {
  const input = $(inputId),
    button = $(buttonId),
    picker = $(pickerId),
    image = button.querySelector("img"),
    label = button.querySelector("span"),
    home = picker.parentElement;
  picker.innerHTML = options
    .map(
      ([value, name, url]) =>
        `<button type="button" class="compact-medal-option${kind === "rank" ? " rank-filter-option" : ""}" data-filter-${kind}="${value}" title="${name}" aria-label="${name}">${value === "ALL" ? '<span class="filter-medal-all">すべて</span>' : url ? `<img src="${url}" alt="">` : EMPTY_OPTION}</button>`,
    )
    .join("");
  const close = () => {
    picker.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (picker.parentElement !== home) home.append(picker);
    picker.classList.remove("psm-floating-medal-picker");
    for (const name of ["left", "right", "top", "max-height"]) picker.style.removeProperty(name);
  };
  filterPickers.add({ button, picker, close });
  function open() {
    for (const filter of filterPickers) filter.close();
    // Portaling avoids clipping by the filter grid and neighboring sort fields.
    document.body.append(picker);
    picker.classList.add("psm-floating-medal-picker");
    picker.hidden = false;
    const rect = button.getBoundingClientRect(),
      panel = $("#scoresPanel").getBoundingClientRect(),
      viewport = window.visualViewport,
      leftEdge = viewport?.offsetLeft || 0,
      topEdge = viewport?.offsetTop || 0,
      viewWidth = viewport?.width || window.innerWidth,
      viewHeight = viewport?.height || window.innerHeight,
      width = picker.getBoundingClientRect().width,
      left = Math.max(
        leftEdge + 12,
        Math.min(panel.left + (panel.width - width) / 2, leftEdge + viewWidth - width - 12),
      ),
      desiredHeight = picker.scrollHeight,
      roomBelow = topEdge + viewHeight - rect.bottom - 12,
      roomAbove = rect.top - topEdge - 12,
      above = roomBelow < desiredHeight && roomAbove > roomBelow,
      available = Math.max(44, Math.min(270, above ? roomAbove - 6 : roomBelow - 6));
    picker.style.left = `${left}px`;
    picker.style.right = "auto";
    picker.style.maxHeight = `${available}px`;
    const actualHeight = picker.getBoundingClientRect().height;
    picker.style.top = `${above ? Math.max(topEdge + 6, rect.top - actualHeight - 6) : rect.bottom + 6}px`;
    button.setAttribute("aria-expanded", "true");
  }
  button.addEventListener("click", () => (picker.hidden ? open() : close()));
  picker.addEventListener("click", (event) => {
    const option = event.target.closest(`[data-filter-${kind}]`);
    if (!option) return;
    select(option.getAttribute(`data-filter-${kind}`));
    close();
    input.dispatchEvent(new Event("change"));
  });
  function select(selected) {
    const [value, name, url] = options.find(([option]) => option === selected) || options[0];
    input.value = value;
    image.src = url;
    image.hidden = !url;
    label.textContent = url ? "" : name;
    label.hidden = Boolean(url);
    button.title = `${description}：${name}`;
    button.setAttribute("aria-label", `${description}：${name}`);
    for (const option of picker.children)
      option.setAttribute("aria-pressed", String(option.getAttribute(`data-filter-${kind}`) === value));
  }
  selectByInput.set(inputId, select);
  select("ALL");
}

const RANK_FILTER_OPTIONS = [
  ["ALL", "全ランク", ""],
  ...RANKS.map((rank) => [rank, rank, rankImageUrl(rank)]),
  ["UNPLAYED", "NO PLAY", ""],
];

export function initFilterPickers() {
  setupFilterPicker("medal", MEDAL_FILTER_OPTIONS, {
    inputId: "#medalFilter",
    buttonId: "#filterMedalButton",
    pickerId: "#filterMedalPicker",
    description: "歴代メダル",
  });
  setupFilterPicker("medal", MEDAL_FILTER_OPTIONS, {
    inputId: "#currentMedalFilter",
    buttonId: "#filterCurrentMedalButton",
    pickerId: "#filterCurrentMedalPicker",
    description: "今作メダル",
  });
  setupFilterPicker("rank", RANK_FILTER_OPTIONS, {
    inputId: "#rankFilter",
    buttonId: "#filterRankButton",
    pickerId: "#filterRankPicker",
    description: "歴代ランク",
  });
  setupFilterPicker("rank", RANK_FILTER_OPTIONS, {
    inputId: "#currentRankFilter",
    buttonId: "#filterCurrentRankButton",
    pickerId: "#filterCurrentRankPicker",
    description: "今作ランク",
  });
  // A body-level palette must close when the viewport moves or the user taps elsewhere.
  document.addEventListener("pointerdown", (event) => {
    for (const { picker, button, close } of filterPickers)
      if (!picker.hidden && !picker.contains(event.target) && !button.contains(event.target)) close();
  });
  window.addEventListener("scroll", closeFilterPickers, true);
  window.addEventListener("resize", closeFilterPickers);
  window.visualViewport?.addEventListener("resize", closeFilterPickers);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeFilterPickers();
  });
}
