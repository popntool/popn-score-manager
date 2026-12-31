import { requireDb } from "./supabase.js?v=20261231025";
import { popClassSelection } from "../lib/rating.js?v=20261231025";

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

export async function listPsrSnapshots() {
  const { data, error } = await requireDb()
    .from("psr_snapshots")
    .select("id,created_at,total,official_popn_class,automatic,rows")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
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
      Number(r.pop_class) || 0,
    ]),
  );
// A sync may not deliver the official class; that alone is no change.
const isSameClass = (a, b) => a == null || b == null || Number(a) === Number(b);

// Resolves to "saved", "same" when nothing changed since the latest save, or "empty".
export async function savePsrSnapshot(rows, official = null, { automatic = false } = {}) {
  const selected = selectRows(rows);
  if (!selected.rows.length) return "empty";
  const db = requireDb();
  const {
    data: { user },
    error: authError,
  } = await db.auth.getUser();
  if (authError || !user) throw authError || new Error("ログインが必要です。");
  const officialClass = Number.isFinite(Number(official)) && official !== null ? Number(official) : null;
  const { data: latest, error: latestError } = await db
    .from("psr_snapshots")
    .select("official_popn_class,rows")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throw latestError;
  if (
    latest &&
    contentKey(latest.rows || []) === contentKey(selected.rows) &&
    isSameClass(latest.official_popn_class, officialClass)
  )
    return "same";
  const { error } = await db.from("psr_snapshots").insert({
    user_id: user.id,
    total: selected.total,
    official_popn_class: officialClass,
    rows: selected.rows,
    automatic,
  });
  if (error) throw error;
  return "saved";
}

export async function deletePsrSnapshot(id) {
  const { error } = await requireDb().from("psr_snapshots").delete().eq("id", id);
  if (error) throw error;
}

export function comparePsrSnapshot(saved, currentRows) {
  const current = selectRows(currentRows);
  const key = (r) => `${r.song_id || r.master_key}|${r.chart}`,
    oldMap = new Map((saved.rows || []).map((r) => [key(r), r]));
  return {
    current,
    items: current.rows.map((r) => {
      const before = oldMap.get(key(r));
      return {
        ...r,
        previous: before || null,
        delta: before ? Number(r.version_score || 0) - Number(before.version_score || 0) : null,
      };
    }),
    removed: (saved.rows || []).filter((r) => !current.rows.some((x) => key(x) === key(r))),
  };
}
