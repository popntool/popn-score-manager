import { requireDb } from "./supabase.js?v=20261231011";
import { CHART_LEVEL_FIELDS } from "../lib/charts.js?v=20261231011";
import { currentMedalForNewSong } from "../lib/medals.js?v=20261231011";
import { rankFromScore } from "../lib/rating.js?v=20261231011";

// The current-version columns of user_scores hold this version's records; others use user_version_scores.
export const HIGH_CHEERS_SLUG = "master_cdbb557d24080162a681ae5c";

// Supabase returns at most 1,000 rows per request. Ask for the expected pages at the
// same time instead of one after another; continue only while the last page is full.
const PAGE_ROWS = 1000;
async function fetchAllPages(expectedPages, query) {
  const rows = [];
  for (let first = 0; ; first += expectedPages) {
    const pages = await Promise.all(
      Array.from({ length: expectedPages }, (_, i) => {
        const from = (first + i) * PAGE_ROWS;
        return query().range(from, from + PAGE_ROWS - 1);
      }),
    );
    for (const { data, error } of pages) {
      if (error) throw error;
      rows.push(...(data || []));
    }
    if ((pages.at(-1).data || []).length < PAGE_ROWS) return rows;
  }
}
const chartKey = (songId, chart) => `${songId}|${String(chart || "").toUpperCase()}`;

// Data shared by every user: it changes only when the song master is edited.
// wikiComplete=false means the difficulty table failed to load and must not be cached.
export async function loadCatalogBase() {
  const db = requireDb();
  const [versionResult, songs, wiki] = await Promise.all([
    db.from("game_versions").select("id,name,sort_order,is_current"),
    fetchAllPages(3, () =>
      db
        .from("songs")
        .select("id,master_key,genre,title,artist,banner_url,light_level,normal_level,hyper_level,ex_level,version_id")
        .order("title")
        .order("id"),
    ),
    fetchAllPages(5, () =>
      db
        .from("song_wiki_difficulties")
        .select("song_id,chart,difficulty_text,difficulty_value")
        .order("song_id")
        .order("chart"),
    ).catch((error) => {
      console.warn("Wiki難易度を読み込めませんでした。", error);
      return null;
    }),
  ]);
  if (versionResult.error) throw versionResult.error;
  return { versions: versionResult.data || [], songs, wiki: wiki || [], wikiComplete: Boolean(wiki) };
}

export async function loadUserScoreRows(userId, selectedVersion = null) {
  if (!userId) return { scores: [], slots: [] };
  const db = requireDb(),
    useSlots = selectedVersion && selectedVersion.slug !== HIGH_CHEERS_SLUG;
  const [scores, slots] = await Promise.all([
    fetchAllPages(4, () =>
      db
        .from("user_scores")
        .select(
          "id,song_id,chart,score,official_score,manual_history_score,version_score,current_clear_status,current_medal_code,medal_code,rank_code,source,updated_at",
        )
        .eq("user_id", userId)
        .or(
          "score.gt.0,version_score.gt.0,medal_code.neq.none,current_medal_code.neq.none,current_clear_status.neq.unplayed",
        )
        .order("song_id")
        .order("chart"),
    ),
    useSlots
      ? fetchAllPages(2, () =>
          db
            .from("user_version_scores")
            .select("song_id,chart,version_score,current_clear_status,current_medal_code")
            .eq("user_id", userId)
            .eq("game_version_id", selectedVersion.id)
            .order("song_id")
            .order("chart"),
        )
      : [],
  ]);
  return { scores, slots };
}

export function buildScoreCatalog(base, userRows, selectedVersion = null) {
  const useSlots = selectedVersion && selectedVersion.slug !== HIGH_CHEERS_SLUG;
  const versions = new Map(base.versions.map((version) => [version.id, version]));
  const wikiMap = new Map(
    base.wiki.map((row) => [
      chartKey(row.song_id, row.chart),
      {
        wiki_difficulty_text: row.difficulty_text || "",
        wiki_difficulty_value: row.difficulty_value == null ? null : Number(row.difficulty_value),
      },
    ]),
  );
  const scoreMap = new Map(userRows.scores.map((row) => [chartKey(row.song_id, row.chart), row]));
  const slotMap = new Map(userRows.slots.map((row) => [chartKey(row.song_id, row.chart), row]));
  return base.songs.flatMap((song) =>
    CHART_LEVEL_FIELDS.filter(([, key]) => Number(song[key]) > 0).map(([chart, key]) => {
      const id = chartKey(song.id, chart),
        version = versions.get(song.version_id),
        saved = scoreMap.get(id);
      const wiki = wikiMap.get(id) || { wiki_difficulty_text: "", wiki_difficulty_value: null };
      const common = {
        ...song,
        ...wiki,
        song_id: song.id,
        chart,
        level: song[key],
        version_name: version?.name || "未設定",
        version_order: version?.sort_order ?? 9999,
        version_is_current: selectedVersion ? song.version_id === selectedVersion.id : Boolean(version?.is_current),
      };
      if (!saved)
        return {
          ...common,
          id: `catalog:${song.id}:${chart}`,
          score: 0,
          official_score: 0,
          manual_history_score: 0,
          version_score: 0,
          current_clear_status: "unplayed",
          current_medal_code: "none",
          medal_code: "none",
          rank_code: "none",
          source: "catalog",
        };
      const slot = useSlots ? slotMap.get(id) : null;
      return currentMedalForNewSong({
        ...common,
        ...saved,
        release_is_current: selectedVersion ? Boolean(selectedVersion.is_current) : Boolean(version?.is_current),
        version_score: useSlots ? slot?.version_score || 0 : saved.version_score,
        current_clear_status: useSlots ? slot?.current_clear_status || "failed" : saved.current_clear_status,
        current_medal_code: useSlots ? slot?.current_medal_code || "none" : saved.current_medal_code || "none",
      });
    }),
  );
}
export async function saveScore(
  songId,
  chart,
  historyScore,
  versionScore,
  medalCode,
  currentClearStatus,
  currentMedalCode,
  gameVersion,
) {
  const history = Math.max(0, Math.min(100000, Number(historyScore) || 0)),
    version = Math.max(0, Math.min(100000, Number(versionScore) || 0)),
    { error } = await requireDb().rpc("save_manual_score_v320", {
      p_song_id: songId,
      p_chart: chart,
      p_history_score: history,
      p_version_score: version,
      p_medal_code: medalCode,
      p_rank_code: rankFromScore(version, currentMedalCode),
      p_current_clear_status: currentClearStatus,
      p_current_medal_code: currentMedalCode,
      p_game_version_id: gameVersion.id,
    });
  if (error) throw error;
}

export async function syncScores(records, onProgress, gameVersion) {
  const allowedStatuses = ["unplayed", "failed", "easy", "long_off", "clear", "full_combo", "perfect"],
    rows = records
      .filter(
        (x) =>
          Number(x.score) > 0 ||
          Number(x.version_score) > 0 ||
          String(x.medal_code || "none").toLowerCase() !== "none" ||
          String(x.rank_code || "none").toLowerCase() !== "none" ||
          ["failed", "clear", "full_combo", "perfect", "easy", "long_off"].includes(
            String(x.current_clear_status || "").toLowerCase(),
          ),
      )
      .map((x) => ({
        ...x,
        score: Math.max(0, Number(x.score) || 0),
        version_score: Math.max(0, Number(x.version_score) || 0),
        current_clear_status: allowedStatuses.includes(String(x.current_clear_status || "").toLowerCase())
          ? String(x.current_clear_status).toLowerCase()
          : "failed",
      }));
  if (!rows.length) return { saved: 0, unmatched: 0, failed: 0, failed_details: [], retries: 0 };
  // v3.3.33 serializes the per-user stats-cache refresh in PostgreSQL, so two save batches
  // can safely run in parallel again. Keep the 60-record batch size to avoid statement timeouts.
  const db = requireDb(),
    BATCH = 60,
    WORKERS = 2,
    MAX_RETRIES = 4,
    queue = [];
  for (let i = 0; i < rows.length; i += BATCH) queue.push(rows.slice(i, i + BATCH));
  let saved = 0,
    unmatched = 0,
    failed = 0,
    done = 0,
    retries = 0,
    cursor = 0,
    activeRetries = 0;
  const failedDetails = [],
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const report = () =>
    onProgress?.({ done, total: rows.length, saved, unmatched, failed, retries, retrying: activeRetries > 0 });
  async function send(batch, attempt = 0) {
    let data, error;
    try {
      ({ data, error } = await db.rpc("sync_my_scores_v320", {
        p_records: batch,
        p_game_version_id: gameVersion.id,
        p_source_path: gameVersion.sync_path,
      }));
    } catch (e) {
      error = e;
    }
    if (error) {
      const message = String(error.message || error),
        temporary =
          /statement timeout|canceling statement due to statement timeout|fetch|network|failed to fetch|load failed|timeout|502|503|504|429|too many requests|connection|gateway/i.test(
            message,
          );
      if (temporary && attempt < MAX_RETRIES) {
        retries++;
        activeRetries++;
        report();
        try {
          await wait(700 * Math.pow(2, attempt));
          return await send(batch, attempt + 1);
        } finally {
          activeRetries--;
          report();
        }
      }
      if (batch.length > 1) {
        retries++;
        const half = Math.ceil(batch.length / 2);
        await send(batch.slice(0, half));
        await send(batch.slice(half));
        return;
      }
      const row = batch[0] || {};
      failed++;
      done++;
      failedDetails.push({
        master_key: row.master_key || "",
        genre: row.genre || "",
        title: row.title || "",
        artist: row.artist || "",
        chart: String(row.chart || "").toUpperCase(),
        score: Number(row.score) || 0,
        version_score: Number(row.version_score) || 0,
        medal_code: String(row.medal_code || "none"),
        current_medal_code: String(row.current_medal_code || "none"),
        error: message.slice(0, 500),
      });
      report();
      console.error("score sync record failed", row, error);
      return;
    }
    const result = data?.[0] || { saved: 0, unmatched: batch.length };
    saved += Number(result.saved) || 0;
    unmatched += Number(result.unmatched) || 0;
    done += batch.length;
    report();
  }
  report();
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      for (;;) {
        const index = cursor++;
        if (index >= queue.length) return;
        await send(queue[index]);
      }
    }),
  );
  return { saved, unmatched, failed, failed_details: failedDetails, retries };
}

// Read-only matching diagnosis; does not send scores to any service other than the configured Supabase project.
export async function diagnoseSyncMatches(records) {
  const { data, error } = await requireDb().rpc("diagnose_sync_matches", { p_records: records });
  if (error) throw error;
  return data?.[0] || { key_match: 0, identity_match: 0, title_only_match: 0, unmatched: 0 };
}
