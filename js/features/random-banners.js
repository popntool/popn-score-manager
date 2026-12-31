// Random song banners for the wall behind the loading screen and the top of the menu.
import { state } from "../state.js?v=20261231015";

const STORAGE_KEY = "psm-loading-banners";
const FETCH_COUNT = 16;
const KEEP_COUNT = 96;

function randomBanners(count) {
  const urls = [...new Set(state.scores.map((row) => row.banner_url).filter(Boolean))],
    picked = [];
  while (picked.length < count && urls.length)
    picked.push(urls.splice(Math.floor(Math.random() * urls.length), 1)[0]);
  return picked;
}

export function fillBannerWall(wall, count) {
  wall.replaceChildren(
    ...randomBanners(count).map((url) => {
      const image = new Image(244, 58);
      image.alt = "";
      image.src = url;
      return image;
    }),
  );
}

// The next loading screen cannot wait for downloads, so its banners are fetched during this visit
// and remembered only once the browser has them. The oldest ones make room for the new.
export function prepareNextLoadingBanners() {
  if (navigator.connection?.saveData) return;
  setTimeout(async () => {
    const urls = randomBanners(FETCH_COUNT),
      loaded = await Promise.all(
        urls.map(
          (url) =>
            new Promise((resolve) => {
              const image = new Image();
              image.fetchPriority = "low";
              image.onload = () => resolve(url);
              image.onerror = () => resolve(null);
              image.src = url;
            }),
        ),
      ),
      ready = loaded.filter(Boolean);
    try {
      const known = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set([...ready, ...known])].slice(0, KEEP_COUNT)));
    } catch {
      // Storage unavailable: the loading screen uses its own set.
    }
  }, 3000);
}
