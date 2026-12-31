import { fetchAllRows, requireDb } from "./supabase.js?v=20261231025";
import { bannerExtension, downloadBlob } from "../lib/files.js?v=20261231025";

let versionNameCache = null;
export async function versionNames(db) {
  if (versionNameCache) return versionNameCache;
  const { data, error } = await db.from("game_versions").select("id,name");
  if (error) throw error;
  versionNameCache = new Map((data || []).map((v) => [v.id, v.name]));
  return versionNameCache;
}

export async function isAdmin() {
  const { data, error } = await requireDb().rpc("is_admin");
  if (error) throw error;
  return !!data;
}

export async function loadAdminNotices() {
  const db = requireDb(),
    { data, error } = await db.rpc("admin_notice_counts_v32");
  if (!error) {
    const row = Array.isArray(data) ? data[0] : data;
    if (row)
      return {
        requests: Number(row.requests) || 0,
        banners: Number(row.banners) || 0,
        feedback: Number(row.feedback) || 0,
      };
  }
  const safe = async (promise) => {
      try {
        return await promise;
      } catch {
        return null;
      }
    },
    [requests, banners, feedback] = await Promise.all([
      safe(db.from("song_requests").select("id", { count: "exact", head: true }).eq("status", "pending")),
      safe(db.rpc("admin_list_banner_requests", { p_search: "" })),
      safe(db.rpc("admin_list_feedback", { p_search: "" })),
    ]);
  return {
    requests: Number(requests?.count) || 0,
    banners: Array.isArray(banners?.data) ? banners.data.filter((x) => String(x.image_path || "").trim()).length : 0,
    feedback: Array.isArray(feedback?.data)
      ? feedback.data.filter(
          (x) => String(x.status || "pending").toLowerCase() === "pending" && String(x.message || "").trim(),
        ).length
      : 0,
  };
}

export async function updateStatus(table, id, status, adminReply) {
  const data = { status };
  if (adminReply !== undefined) data.admin_reply = adminReply;
  const { error } = await requireDb().from(table).update(data).eq("id", id);
  if (error) throw error;
}

export async function deleteFeedback(id) {
  const { error } = await requireDb().from("feedback_reports").delete().eq("id", id);
  if (error) throw error;
}

// Handles every identical request at once. Returns how many held charts were registered.
export async function approveSongRequest(id, level) {
  const { data, error } = await requireDb().rpc("approve_song_request_v3", { p_request_id: id, p_level: level });
  if (error) throw error;
  return Number(data) || 0;
}

export async function rejectSongRequest(id) {
  const { error } = await requireDb().rpc("reject_song_request_v2", { p_request_id: id });
  if (error) throw error;
}

export async function approveBannerRequest(id, imagePath) {
  const db = requireDb(),
    source = db.storage.from("banner-requests"),
    destination = db.storage.from("song-banners");
  const { data: file, error: downloadError } = await source.download(imagePath);
  if (downloadError) throw downloadError;
  if (!file) throw new Error("申請画像を取得できませんでした。");
  let extension;
  try {
    extension = bannerExtension(file);
  } catch {
    throw new Error("申請画像の形式またはサイズが不正です。");
  }
  const targetPath = `songs/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await destination.upload(targetPath, file, {
    contentType: file.type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (uploadError) throw uploadError;
  const url = destination.getPublicUrl(targetPath).data.publicUrl;
  const { error } = await db.rpc("approve_banner_request", { p_request_id: id, p_banner_url: url });
  if (error) throw error;
}

export async function rejectBannerRequest(id) {
  const { error } = await requireDb().from("banner_requests").update({ status: "rejected" }).eq("id", id);
  if (error) throw error;
}

export async function saveVersion(v, id) {
  const data = {
      name: v.name.trim(),
      slug: v.slug.trim(),
      sort_order: Number(v.sort_order),
      is_current: v.is_current,
      is_active: v.is_active,
      sync_path: v.sync_path || null,
    },
    db = requireDb(),
    r = id ? await db.from("game_versions").update(data).eq("id", id) : await db.from("game_versions").insert(data);
  if (r.error) throw r.error;
  versionNameCache = null;
}

export async function deleteVersion(id) {
  const { error } = await requireDb().from("game_versions").delete().eq("id", id);
  if (error) throw error;
  versionNameCache = null;
}

export async function saveSong(v, id) {
  const n = (x) => (x ? Number(x) : null),
    text = (x) =>
      String(x ?? "")
        .replaceAll("　", " ")
        .trim(),
    data = {
      master_key: text(v.master_key),
      genre: text(v.genre),
      title: text(v.title),
      artist: text(v.artist),
      banner_url: text(v.banner_url),
      light_level: n(v.light_level),
      normal_level: n(v.normal_level),
      hyper_level: n(v.hyper_level),
      ex_level: n(v.ex_level),
      version_id: v.version_id || null,
    },
    db = requireDb(),
    r = id ? await db.from("songs").update(data).eq("id", id) : await db.from("songs").insert(data);
  if (r.error) throw r.error;
}

export async function uploadSongBanner(file) {
  if (!file?.size) return "";
  const ext = bannerExtension(file),
    path = `songs/${crypto.randomUUID()}.${ext}`,
    db = requireDb(),
    { error } = await db.storage
      .from("song-banners")
      .upload(path, file, { cacheControl: "31536000", contentType: file.type, upsert: false });
  if (error) throw error;
  return db.storage.from("song-banners").getPublicUrl(path).data.publicUrl;
}

export async function loadVersions() {
  const { data, error } = await requireDb()
    .from("game_versions")
    .select("id,name,slug,sort_order,is_current,sync_path")
    .eq("is_active", true)
    .order("sort_order");
  if (error) throw error;
  return data || [];
}

export async function deleteUser(userId) {
  const { error } = await requireDb().rpc("admin_delete_user", { p_user_id: userId });
  if (error) throw error;
}

export async function clearMyRegisteredScores() {
  const db = requireDb(),
    {
      data: { user },
      error: userError,
    } = await db.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("ログインが必要です。");
  const { error } = await db.from("user_scores").delete().eq("user_id", user.id);
  if (error) throw error;
}

export async function exportUserScoresCsv(userId, username = "user") {
  const db = requireDb();
  const all = await fetchAllRows(() =>
    db
      .from("user_scores")
      .select(
        "chart,version_score,current_clear_status,songs!inner(title,version_id,light_level,normal_level,hyper_level,ex_level)",
      )
      .eq("user_id", userId)
      .or(
        "source.neq.sync,score.neq.0,official_score.neq.0,manual_history_score.neq.0,version_score.neq.0,medal_code.neq.none,rank_code.neq.none,current_clear_status.neq.unplayed,current_medal_code.neq.none,current_medal_manual.eq.true",
      )
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true }),
  );
  const { data: versions, error: versionsError } = await db.from("game_versions").select("id,name");
  if (versionsError) throw versionsError;
  const versionNames = new Map((versions || []).map((v) => [v.id, v.name]));
  const csvCell = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`,
    statusLabel = {
      unplayed: "未プレー",
      failed: "未クリア",
      easy: "イージー",
      long_off: "ロングオフ",
      clear: "クリア",
      full_combo: "フルコンボ",
      perfect: "パーフェクト",
    },
    header = ["バージョン", "曲名", "レベル", "今作クリア状況", "今作スコア"],
    lines = [header.map(csvCell).join(",")];
  for (const row of all) {
    const chart = String(row.chart || "").toLowerCase(),
      level = row.songs?.[`${chart}_level`] ?? "",
      status = statusLabel[String(row.current_clear_status || "failed").toLowerCase()] || "未クリア";
    lines.push(
      [
        versionNames.get(row.songs?.version_id) || "未設定",
        row.songs?.title || "",
        level,
        status,
        Number(row.version_score) || 0,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }),
    safe = String(username || "user").replace(/[\\/:*?"<>|]/g, "_");
  downloadBlob(blob, `${safe}_登録データ.csv`);
  return all.length;
}

export async function decideSyncCorrection(fingerprint, decision, songId) {
  const { error } = await requireDb().rpc("admin_decide_sync_correction", {
    p_fingerprint: fingerprint,
    p_decision: decision,
    p_song_id: songId || null,
  });
  if (error) throw error;
}

export async function loadCorrectionNoticeCounts() {
  const { data, error } = await requireDb().rpc("admin_sync_correction_counts");
  if (error) throw error;
  return { pending: Number(data?.pending) || 0 };
}
