// "昇順/降順" does not say which end comes first, so name the direction per field.
const HIGH_LOW = { asc: "低い順", desc: "高い順" };
const DIRECTION_LABELS = {
  medal: { asc: "良い順", desc: "悪い順" },
  current_medal: { asc: "良い順", desc: "悪い順" },
  title: { asc: "あいうえお順", desc: "逆順" },
  username: { asc: "あいうえお順", desc: "逆順" },
  version: { asc: "古い順", desc: "新しい順" }
};

export function updateSortDirectionLabels(fieldSelect, orderSelect) {
  const labels = DIRECTION_LABELS[fieldSelect.value] || HIGH_LOW;
  for (const option of orderSelect.options) option.textContent = labels[option.value];
}
