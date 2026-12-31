import { requireDb } from "./supabase.js?v=20270101001";

// Called after scores are read back from Supabase. The function also refreshes the highest clear of the
// user list; its name dates from the rating this site used before the pop'n class.
export async function saveMyClassSummary(total, gameVersion) {
  if (!gameVersion?.id) throw new Error("ポップンクラスの対象バージョンが未選択です。");
  if (!Number.isFinite(total) || total < 0) throw new Error("ポップンクラスの値が不正です。");
  const { data, error } = await requireDb().rpc("save_my_psr_summary_v3379", {
    p_game_version_id: gameVersion.id,
    p_psr: total,
  });
  if (error) throw new Error(`ポップンクラスの集計結果を保存できませんでした：${error.message || error}`);
  return Number(data);
}
