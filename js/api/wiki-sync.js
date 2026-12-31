import { isMissingTable, requireDb } from "./supabase.js?v=20261231013";

export async function loadWikiDifficultiesForSongs(songIds) {
  const ids = [...new Set((songIds || []).filter(Boolean))];
  if (!ids.length) return new Map();
  const { data, error } = await requireDb()
    .from("song_wiki_difficulties")
    .select(
      "song_id,chart,level,difficulty_text,difficulty_label,difficulty_value,difficulty_sigma,source_url,synced_at",
    )
    .in("song_id", ids)
    .order("chart");
  if (error) {
    if (isMissingTable(error)) return new Map();
    throw error;
  }
  const map = new Map();
  for (const row of data || []) {
    if (!map.has(row.song_id)) map.set(row.song_id, []);
    map.get(row.song_id).push(row);
  }
  return map;
}

async function syncWikiDifficulties(level) {
  const db = requireDb();
  const { data, error } = await db.functions.invoke("wiki-sync", { body: { level: Number(level) } });
  if (error) {
    let message = error.message || String(error);
    try {
      const body = await error.context?.json?.();
      if (body?.error) message = body.error;
    } catch {}
    throw new Error(message);
  }
  if (!data?.ok) throw new Error(data?.error || "wiki同期に失敗しました。");
  return data;
}

export async function syncWikiDifficultyRange({ minLevel = 29, maxLevel = 50, onProgress } = {}) {
  const min = Math.max(29, Math.min(50, Number(minLevel) || 29));
  const max = Math.max(min, Math.min(50, Number(maxLevel) || 50));
  const levels = [];
  for (let level = max; level >= min; level--) levels.push(level);
  const summary = {
    min_level: min,
    max_level: max,
    parsed: 0,
    matched: 0,
    unmatched_count: 0,
    failed_count: 0,
    unmatched: [],
    failed: [],
    results: [],
  };
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i];
    onProgress?.({ level, index: i + 1, total: levels.length });
    try {
      const result = await syncWikiDifficulties(level);
      summary.results.push(result);
      summary.parsed += Number(result.parsed) || 0;
      summary.matched += Number(result.matched) || 0;
      summary.unmatched_count += Number(result.unmatched_count) || 0;
      for (const row of result.unmatched || []) summary.unmatched.push({ ...row, level });
    } catch (error) {
      summary.failed.push({ level, error: error?.message || String(error) });
      summary.failed_count++;
    }
  }
  return summary;
}
