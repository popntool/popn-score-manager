import { requireDb } from "./supabase.js?v=20270101002";
import { buildScoreCatalog, loadCatalogBase, loadUserScoreRows } from "./scores.js?v=20270101002";

const DB_NAME = "popn-score-manager-cache";
const DB_VERSION = 1;
const STORE = "score_catalogs";
const CACHE_SCHEMA = "v20261231003";
const BASE_KEY = `base:${CACHE_SCHEMA}`; // Song master shared by all users and game versions.
const MAX_ENTRIES = 6;

function openCacheDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
  });
}
function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}
async function readCache(key) {
  const db = await openCacheDb();
  try {
    const tx = db.transaction(STORE, "readonly"),
      request = tx.objectStore(STORE).get(key);
    const value = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    await transactionDone(tx);
    return value;
  } finally {
    db.close();
  }
}
async function writeCache(entry) {
  const db = await openCacheDb();
  try {
    const tx = db.transaction(STORE, "readwrite"),
      store = tx.objectStore(STORE);
    store.put(entry);
    const allRequest = store.getAll();
    const entries = await new Promise((resolve, reject) => {
      allRequest.onsuccess = () => resolve((allRequest.result || []).filter((item) => item.key !== BASE_KEY));
      allRequest.onerror = () => reject(allRequest.error);
    });
    entries.sort((a, b) => (Number(b.cachedAt) || 0) - (Number(a.cachedAt) || 0));
    for (const stale of entries.slice(MAX_ENTRIES)) store.delete(stale.key);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}
// Start this before loadScoreCatalogCached() to overlap it with other startup requests.
export async function loadCatalogRevision() {
  const { data, error } = await requireDb().rpc("get_score_catalog_revision_v3233");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("キャッシュ更新番号を取得できませんでした。");
  const base = `${row.song_revision || 0}:${row.game_version_revision || 0}`;
  return { base, all: `${base}:${row.user_score_revision || 0}` };
}
// Removes one user's saved scores from this device.
export async function deleteUserCache(userId) {
  await cacheWrites;
  const db = await openCacheDb();
  try {
    const tx = db.transaction(STORE, "readwrite"),
      store = tx.objectStore(STORE),
      request = store.getAllKeys();
    request.onsuccess = () => {
      for (const key of request.result) if (String(key).includes(`:${userId}:`)) store.delete(key);
    };
    await transactionDone(tx);
  } finally {
    db.close();
  }
}
function cacheKey(userId, selectedVersion) {
  return `${CACHE_SCHEMA}:${userId}:${selectedVersion?.id || "default"}`;
}
async function readFresh(key, revision) {
  try {
    const cached = await readCache(key);
    return cached?.revision === revision && cached.data ? cached.data : null;
  } catch (error) {
    console.warn("Catalog cache read failed.", error);
    return null;
  }
}
// Saving a copy for next time must never delay or break the current screen.
let cacheWrites = Promise.resolve();
function saveInBackground(entries) {
  cacheWrites = cacheWrites
    .then(async () => {
      for (const entry of entries) await writeCache({ ...entry, cachedAt: Date.now() });
    })
    .catch((error) => console.warn("Catalog cache write failed.", error));
}

export async function loadScoreCatalogCached(userId, selectedVersion = null, revisionTask = null) {
  if (!userId) return [];
  let revision = null;
  try {
    revision = await (revisionTask || loadCatalogRevision());
  } catch (error) {
    console.warn("Catalog revision check failed; loading fresh data.", error);
  }
  const key = cacheKey(userId, selectedVersion);
  if (revision) {
    const cached = await readFresh(key, revision.all);
    if (cached) return cached;
  }
  // After a score sync only the user's rows changed, so reuse the saved song master.
  const [userRows, savedBase] = await Promise.all([
    loadUserScoreRows(userId, selectedVersion),
    (async () => {
      const cached = revision && (await readFresh(BASE_KEY, revision.base));
      return cached ? { data: cached, cached: true } : { data: await loadCatalogBase(), cached: false };
    })(),
  ]);
  const base = savedBase.data,
    data = buildScoreCatalog(base, userRows, selectedVersion);
  if (revision && base.wikiComplete) {
    const entries = [{ key, revision: revision.all, data }];
    if (!savedBase.cached) entries.push({ key: BASE_KEY, revision: revision.base, data: base });
    saveInBackground(entries);
  }
  return data;
}
