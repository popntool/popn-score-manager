import { currentUser } from "./auth.js?v=20261231023";
import { requireDb } from "./supabase.js?v=20261231023";
import { bannerExtension } from "../lib/files.js?v=20261231023";

export async function submitSongRequest(values) {
  const client = requireDb(),
    { data, error } = await client.rpc("submit_song_request_v2", {
      p_genre: values.genre.trim(),
      p_title: values.title.trim(),
      p_artist: values.artist.trim(),
      p_chart: values.chart,
      p_level: Number(values.level),
      p_note: values.note.trim(),
    });
  if (error) throw error;
  return data;
}

export async function submitFeedback(values) {
  const message = String(values.message || "").trim();
  if (!message) throw new Error("内容を入力してください。");
  if (message.length > 3000) throw new Error("内容は3000文字以内で入力してください。");
  const official = (message.match(/official:/gi) || []).length,
    registered = (message.match(/registered:/gi) || []).length;
  if (official >= 2 && registered >= 2)
    throw new Error("自動生成された照合ログはそのまま送信できません。問題の内容を要約して送信してください。");
  const client = requireDb();
  const { error } = await client.rpc("submit_feedback_v3254", {
    p_category: values.category,
    p_message: message,
    p_device_name: String(values.device_name || "").trim(),
    p_browser_name: String(values.browser_name || "").trim(),
    p_page_url: location.href,
    p_user_agent: navigator.userAgent,
  });
  if (error) throw error;
}

// The sender's own reports. The filter is needed because admins may read everyone's rows.
export async function loadFeedbackHistory() {
  const user = await currentUser();
  if (!user) return [];
  const { data, error } = await requireDb()
    .from("feedback_reports")
    .select("id,category,message,device_name,browser_name,status,admin_reply,created_at,updated_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
}

export async function loadBannerRequestSongs() {
  const { data, error } = await requireDb().rpc("list_banner_request_songs");
  if (error) throw error;
  return data || [];
}

export async function submitBannerRequest(songId, file) {
  if (!songId) throw new Error("対象曲を選択してください。");
  if (!file?.size) throw new Error("バナー画像を選択してください。");
  const ext = bannerExtension(file),
    db = requireDb(),
    {
      data: { user },
      error: userError,
    } = await db.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("ログインが必要です。");
  const path = `${user.id}/${crypto.randomUUID()}.${ext}`,
    upload = await db.storage
      .from("banner-requests")
      .upload(path, file, { cacheControl: "31536000", contentType: file.type, upsert: false });
  if (upload.error) throw upload.error;
  const { data, error } = await db.rpc("submit_banner_request", { p_song_id: songId, p_image_path: path });
  if (error) {
    await db.storage
      .from("banner-requests")
      .remove([path])
      .catch(() => {});
    throw error;
  }
  return data;
}
