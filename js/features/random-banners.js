// Random song banners for the wall behind the loading screen and the top of the menu.
import { state } from "../state.js?v=20261231009";

const STORAGE_KEY = "psm-loading-banners";
const LOADING_COUNT = 12;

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
// and remembered only once the browser has them.
export function prepareNextLoadingBanners() {
  if (navigator.connection?.saveData) return;
  setTimeout(async () => {
    const urls = randomBanners(LOADING_COUNT),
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
    if (ready.length < 8) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ready));
    } catch {
      // Storage unavailable: the loading screen uses its own set.
    }
  }, 3000);
}
