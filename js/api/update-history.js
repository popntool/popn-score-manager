import { requireDb } from "./supabase.js?v=20261231025";
import { isSameMedal, storedCurrentMedalCode } from "../lib/medals.js?v=20261231025";
import { popClassSelection, rankFromScore } from "../lib/rating.js?v=20261231025";

const key = (r) => `${r.song_id || r.master_key || r.id}|${r.chart}`;
const valid = (r) =>
  r && r.song_id && !String(r.id || "").startsWith("catalog:") && String(r.source || "") !== "catalog";

function recorded(r) {
  return (
    Number(r.score) > 0 ||
    Number(r.version_score) > 0 ||
    String(r.medal_code || "none") !== "none" ||
    String(r.current_medal_code || "none") !== "none"
  );
}

function historySnapshot(rows) {
  return (rows || [])
    .filter((r) => valid(r) && recorded(r))
    .map((r) => ({
      song_id: r.song_id,
      chart: String(r.chart || "").toUpperCase(),
      level: Number(r.level) || 0,
      genre: String(r.genre || ""),
      title: String(r.title || ""),
      banner_url: String(r.banner_url || ""),
      score: Number(r.score) || 0,
      version_score: Number(r.version_score) || 0,
      medal_code: String(r.medal_code || "none"),
      current_medal_code: storedCurrentMedalCode(r),
      rank_code: rankFromScore(Number(r.score) || 0, r.medal_code),
      current_rank_code: rankFromScore(Number(r.version_score) || 0, storedCurrentMedalCode(r)),
    }));
}

const empty = () => ({
  score: 0,
  version_score: 0,
  medal_code: "none",
  current_medal_code: "none",
  rank_code: "none",
  current_rank_code: "none",
});

function historyDiff(before, after) {
  const old = new Map((before || []).map((r) => [key(r), r])),
    newKeys = new Set((after || []).map(key));
  const all = [
    ...(after || []),
    ...(before || []).filter((r) => !newKeys.has(key(r))).map((r) => ({ ...r, ...empty() })),
  ];
  const changes = [];
  for (const next of all) {
    const prev = old.get(key(next)) || empty();
    const fields = [];
    for (const [score, medal, rank, label] of [["version_score", "current_medal_code", "current_rank_code", "今作"]]) {
      if (Number(prev[score] || 0) !== Number(next[score] || 0))
        fields.push({
          kind: "score",
          label: `${label}スコア`,
          before: Number(prev[score]) || 0,
          after: Number(next[score]) || 0,
        });
      if (!isSameMedal(prev[medal], next[medal]))
        fields.push({
          kind: "medal",
          label: `${label}メダル`,
          before: String(prev[medal] || "none"),
          after: String(next[medal] || "none"),
        });
      if (Number(prev[score] || 0) > 0 || Number(next[score] || 0) > 0) {
        if (String(prev[rank] || "none") !== String(next[rank] || "none"))
          fields.push({
            kind: "rank",
            label: `${label}ランク`,
            before: Number(prev[score] || 0) > 0 ? String(prev[rank] || "none") : "none",
            after: Number(next[score] || 0) > 0 ? String(next[rank] || "none") : "none",
          });
      }
    }
    if (fields.length) changes.push({ ...next, fields });
  }
  return changes.sort(
    (a, b) =>
      Number(b.version_score || b.score || 0) - Number(a.version_score || a.score || 0) ||
      a.title.localeCompare(b.title, "ja"),
  );
}

// Older snapshots can include historical-score changes. Keep their underlying data,
// but the update history is defined exclusively by current-version changes.
export function currentChanges(history) {
  return (history?.changes || [])
    .map((row) => ({
      ...row,
      fields: (row.fields || []).filter(
        (field) =>
          String(field.label || "").startsWith("今作") &&
          !(field.kind === "medal" && isSameMedal(field.before, field.after)),
      ),
    }))
    .filter((row) => row.fields.length);
}

const psr = (rows) => popClassSelection(rows || []).total;
async function requireUser(db) {
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) throw error || new Error("ログインしてください");
  return data.user;
}

export async function listUpdateHistory() {
  const db = requireDb();
  const user = await requireUser(db);
  const { data, error } = await db
    .from("update_histories")
    .select(
      "id,created_at,previous_saved_at,source,game_version_name,game_version_id,official_before,official_after,psr_before,psr_after,changed_count,changes",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data || []).map((row) => {
    const changes = currentChanges(row);
    return {
      ...row,
      changed_count: changes.length,
      songs: changes.map(({ song_id, banner_url }) => ({ song_id, banner_url })),
      changes: undefined,
    };
  });
}

// v3.7.3: before-snapshot references always point into the same immutable
// after_snapshot array. Old histories (null/missing delta) retain their original form.
function decodeHistoryBefore(history) {
  const delta = history?.before_snapshot_delta;
  if (delta == null) return history?.before_snapshot;
  const after = history.after_snapshot;
  if (!Array.isArray(after)) throw new Error("更新履歴の保存後データが不正です。");
  if (delta === true) return after;
  if (!Array.isArray(delta)) throw new Error("更新履歴の圧縮形式が不正です。");
  return delta.map((item) => {
    if (Number.isInteger(item) && item >= 0 && item < after.length) return after[item];
    if (item && typeof item === "object" && !Array.isArray(item)) return item;
    throw new Error("更新履歴の保存前データを復元できませんでした。");
  });
}

export async function getUpdateHistory(id) {
  const db = requireDb();
  const user = await requireUser(db);
  const { data, error } = await db.from("update_histories").select("*").eq("id", id).eq("user_id", user.id).single();
  if (error) throw error;
  return { ...data, before_snapshot: decodeHistoryBefore(data) };
}

export async function deleteUpdateHistory(id) {
  const db = requireDb();
  const user = await requireUser(db);
  const { data, error } = await db.from("update_histories").delete().eq("id", id).eq("user_id", user.id).select("id");
  if (error) throw error;
  if (!Array.isArray(data) || !data.some((row) => row.id === id))
    throw new Error("履歴を削除できませんでした。アクセス権限とSQLの適用を確認してください。");
  return true;
}

export async function saveUpdateHistory({ rows, version, official, source = "manual" }) {
  if (!version?.id) throw new Error("ゲームバージョンが選択されていません");
  const db = requireDb();
  const user = await requireUser(db);
  const { data: prior, error: priorError } = await db
    .from("update_histories")
    .select("created_at,after_snapshot,official_after,psr_after")
    .eq("user_id", user.id)
    .eq("game_version_id", version.id)
    .order("created_at", { ascending: false })
    .limit(1);
  if (priorError) throw priorError;
  const previous = prior?.[0],
    after = historySnapshot(rows);
  const before = previous?.after_snapshot || after;
  const changes = previous ? historyDiff(before, after) : [];
  const currentOfficial = Number.isFinite(Number(official)) && official !== null ? Number(official) : null;
  const currentPsr = psr(rows);
  const record = {
    user_id: user.id,
    game_version_id: version.id,
    game_version_name: String(version.name || ""),
    source,
    previous_saved_at: previous?.created_at || null,
    official_before: previous ? previous.official_after : currentOfficial,
    official_after: currentOfficial,
    psr_before: previous ? Number(previous.psr_after) : currentPsr,
    psr_after: currentPsr,
    changed_count: changes.length,
    before_snapshot: before,
    after_snapshot: after,
    changes,
  };
  const { data, error } = await db.from("update_histories").insert(record).select("id").single();
  if (error) throw error;
  return data.id;
}
