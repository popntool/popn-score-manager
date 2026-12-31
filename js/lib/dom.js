// Small DOM helpers shared by every screen.
export const $ = (selector) => document.querySelector(selector);

const HTML_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
export const debounce = (fn, delay = 250) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
};

// Previous/next buttons and a page selector. `name` becomes data-<name> and data-<name>-select.
export function pagerControls(current, pages, name) {
  const options = Array.from(
    { length: pages },
    (_, i) => `<option value="${i + 1}" ${i + 1 === current ? "selected" : ""}>${i + 1} / ${pages}</option>`,
  ).join("");
  return `<div class="pager-controls"><button type="button" data-${name}="${current - 1}" ${current === 1 ? "disabled" : ""} aria-label="前のページ">◀</button><label class="pager-select"><select data-${name}-select aria-label="ページを選択">${options}</select></label><button type="button" data-${name}="${current + 1}" ${current === pages ? "disabled" : ""} aria-label="次のページ">▶</button></div>`;
}

// Scroll so that `target` sits `getOffset()` px below the top. Repeated after layout settles.
export function scrollPageTo(target, getOffset) {
  if (!target) return;
  const scroll = () => {
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - getOffset());
    window.scrollTo({ top, behavior: "auto" });
    document.documentElement.scrollTop = top;
    document.body.scrollTop = top;
  };
  scroll();
  requestAnimationFrame(() => requestAnimationFrame(scroll));
}

export async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) throw new Error("クリップボードへ書き込めませんでした。");
  }
}
