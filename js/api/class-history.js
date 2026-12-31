import { requireDb } from "./supabase.js?v=20270101003";
import { popClassSelection } from "../lib/rating.js?v=20270101003";

const selectRows = (rows) => {
  const { current, other, total } = popClassSelection(rows);
  return {
    total,
    rows: [...current, ...other].map((r, i) => ({
      song_id: r.song_id,
      master_key: r.master_key,
      chart: r.chart,
      level: r.level,
      genre: r.genre,
      title: r.title,
      artist: r.artist,
      banner_url: r.banner_url,
      version_is_current: r.version_is_current,
      score: r.score,
      version_score: r.version_score,
      medal_code: r.medal_code,
      current_medal_code: r.current_medal_code || "none",
      current_clear_status: r.current_clear_status,
      pop_class: r.pop_class,
      position: r.version_is_current ? i + 1 : i - current.length + 1,
    })),
  };
};

export async function listClassSnapshots() {
  const { data, error } = await requireDb()
    .from("psr_snapshots")
    .select("id,created_at,total,official_popn_class,automatic,rows")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  // Saves made before the site calculated the class itself hold another rating in "total".
  return (data || []).map((row) => ({ ...row, total: Number(row.official_popn_class ?? row.total) }));
}

// What makes two saves different; texts and banners may be corrected later without a change of the record.
const contentKey = (rows) =>
  JSON.stringify(
    rows.map((r) => [
      r.song_id || r.master_key,
      r.chart,
      Boolean(r.version_is_current),
      Number(r.score) || 0,
      Number(r.version_score) || 0,
      r.medal_code || "none",
      r.current_medal_code || "none",
      r.current_clear_status || "",
      Number(r.level) || 0,
    ]),
  );

// Resolves to "saved", "same" when nothing changed since the latest save, or "empty".
export async function saveClassSnapshot(rows, { automatic = false } = {}) {
  const selected = selectRows(rows);
  if (!selected.rows.length) return "empty";
  const db = requireDb();
  const {
    data: { user },
    error: authError,
  } = await db.auth.getUser();
  if (authError || !user) throw authError || new Error("ログインが必要です。");
  const { data: latest, error: latestError } = await db
    .from("psr_snapshots")
    .select("rows")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throw latestError;
  if (latest && contentKey(latest.rows || []) === contentKey(selected.rows)) return "same";
  const { error } = await db.from("psr_snapshots").insert({
    user_id: user.id,
    total: selected.total,
    official_popn_class: selected.total,
    rows: selected.rows,
    automatic,
  });
  if (error) throw error;
  return "saved";
}

export async function deleteClassSnapshot(id) {
  const { error } = await requireDb().from("psr_snapshots").delete().eq("id", id);
  if (error) throw error;
}

export function compareClassSnapshot(saved, currentRows) {
  const current = selectRows(currentRows),
    before = selectRows(saved.rows || []).rows;
  const key = (r) => `${r.song_id || r.master_key}|${r.chart}`,
    oldMap = new Map(before.map((r) => [key(r), r]));
  return {
    current,
    before,
    items: current.rows.map((r) => {
      const old = oldMap.get(key(r));
      return {
        ...r,
        previous: old || null,
        delta: old ? Number(r.version_score || 0) - Number(old.version_score || 0) : null,
      };
    }),
    removed: before.filter((r) => !current.rows.some((x) => key(x) === key(r))),
  };
}
