import { requireDb } from "./supabase.js?v=20261231003";
import { popClassSelection } from "../lib/rating.js?v=20261231003";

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
    .select("id,created_at,total,official_popn_class,rows")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
}

export async function savePsrSnapshot(rows, official = null, { automatic = false } = {}) {
  const selected = selectRows(rows);
  if (!selected.rows.length) return null;
  const db = requireDb();
  const {
    data: { user },
    error: authError,
  } = await db.auth.getUser();
  if (authError || !user) throw authError || new Error("ログインが必要です。");
  const { data, error } = await db
    .from("psr_snapshots")
    .insert({
      user_id: user.id,
      total: selected.total,
      official_popn_class: Number.isFinite(Number(official)) && official !== null ? Number(official) : null,
      rows: selected.rows,
      automatic,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data;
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
