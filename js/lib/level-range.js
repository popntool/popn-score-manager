const HIGHEST = 50;

function fillLevels(select, lowest) {
  select.replaceChildren();
  for (let level = HIGHEST; level >= lowest; level--) select.add(new Option(`Lv.${level}`, String(level)));
}

// Two level lists, lowest and highest. The right one only offers the left level and above, and moves up with it.
export function initLevelRange(from, to, onChange) {
  fillLevels(from, 1);
  fillLevels(to, 1);
  from.value = "1";
  to.value = String(HIGHEST);
  from.addEventListener("change", () => {
    const end = Math.max(Number(to.value), Number(from.value));
    fillLevels(to, Number(from.value));
    to.value = String(end);
    onChange();
  });
  to.addEventListener("change", onChange);
}
