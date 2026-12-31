// Shared text for image sharing across the app. Keep this in one place.
export const HASHTAG = "#popn_score_manager";

const SHARE_TEXT = `${HASHTAG}\n`;
const BANNER_EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const MAX_BANNER_BYTES = 2 * 1024 * 1024;
// File extension for an uploadable banner image; throws when the type or size is not accepted.
export function bannerExtension(file) {
  const extension = BANNER_EXTENSIONS[file.type];
  if (!extension) throw new Error("PNG・JPEG・WebP・GIF画像を選択してください。");
  if (file.size > MAX_BANNER_BYTES) throw new Error("バナー画像は2MB以下にしてください。");
  return extension;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Opens the share sheet. Returns "shared", "cancelled", or null when sharing is unavailable.
export async function shareFile(file, title) {
  if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({ files: [file], title, text: SHARE_TEXT });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
    }
  }
  return null;
}
