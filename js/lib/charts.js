// The four charts of a song: names, columns, labels, colours and display order.
export const CHART_LEVEL_FIELDS = [
  ["LIGHT", "light_level"],
  ["NORMAL", "normal_level"],
  ["HYPER", "hyper_level"],
  ["EX", "ex_level"],
];

export const CHARTS = CHART_LEVEL_FIELDS.map(([chart]) => chart);
export const CHART_LABELS = { LIGHT: "L", NORMAL: "N", HYPER: "H", EX: "EX" };
// Same values as --chart-* in css/base.css (canvas images cannot read CSS variables).
export const CHART_COLORS = { LIGHT: "#3695d5", NORMAL: "#33b75d", HYPER: "#efbd31", EX: "#e9478e" };

const CHART_ORDER = { EX: 0, HYPER: 1, NORMAL: 2, LIGHT: 3 };
export const compareCharts = (a, b) => (CHART_ORDER[a.chart] ?? 9) - (CHART_ORDER[b.chart] ?? 9);
