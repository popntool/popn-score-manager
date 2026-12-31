import { loadVersions, saveSong, saveVersion, uploadSongBanner } from "../../api/admin.js?v=20270101002";
import { invalidateUserCache } from "../../api/users.js?v=20270101002";
import { currentAdminTab, renderAdmin } from "./list.js?v=20270101002";
import { CHART_LABELS, CHART_LEVEL_FIELDS } from "../../lib/charts.js?v=20270101002";
import { $, escapeHtml } from "../../lib/dom.js?v=20270101002";
import { refreshGameVersions } from "../../session.js?v=20270101002";
import { state } from "../../state.js?v=20270101002";

// The banners that come with the site are registered by their path, not a full address.
const BANNER_URL_PATTERN = "\\s*(https?://|\\./assets/).+";

let adminEdit = null;
function versionSlug(name) {
  const normalized = String(name || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (normalized) return normalized;
  let hash = 2166136261;
  for (const char of String(name || "")) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `version-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export async function openAdminEditor(kind, item = {}) {
  adminEdit = { kind, item };
  const fields = $("#adminEditFields");
  if (kind === "version") {
    if (!item.id) {
      const existing = await loadVersions();
      const next =
        Math.max(29, ...existing.filter((v) => Number(v.sort_order) < 100).map((v) => Number(v.sort_order) || 0)) + 1;
      item.sort_order = next;
    }
    $("#adminEditTitle").textContent = item.id ? "バージョン編集" : "バージョン追加";
    fields.innerHTML = `<label>表示名<input name="name" required value="${escapeHtml(item.name)}"></label><label>識別名<input name="slug" required readonly pattern="[a-z0-9_-]+" value="${escapeHtml(item.slug)}"><small>${item.id ? "識別名は変更できません。" : "表示名から自動入力されます。"}</small></label><label>公式サイトURL（同期対応時は必須）<input name="sync_path" type="url" value="${escapeHtml(item.sync_path ? `https://p.eagate.573.jp${item.sync_path}` : "")}" placeholder="https://p.eagate.573.jp/game/popn/popn30/"><small>公式サイトの曲データページURLを登録。未登録のURLからは同期できません。</small></label><label>並び順<input name="sort_order" type="number" required value="${item.sort_order ?? 0}"></label><label class="check-row"><input name="is_current" type="checkbox" ${item.is_current ? "checked" : ""}>現行バージョン</label><label class="check-row"><input name="is_active" type="checkbox" ${item.is_active !== false ? "checked" : ""}>有効</label>`;
    if (!item.id) {
      const nameInput = fields.querySelector('[name="name"]'),
        slugInput = fields.querySelector('[name="slug"]'),
        syncSlug = () => {
          slugInput.value = versionSlug(nameInput.value);
        };
      nameInput.addEventListener("input", syncSlug);
      syncSlug();
    }
  } else {
    const versions = await loadVersions(),
      generated = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
    $("#adminEditTitle").textContent = item.id ? "曲マスター編集" : "曲マスター追加";
    fields.innerHTML = `<label>曲ID<input name="master_key" readonly value="${escapeHtml(item.master_key || generated)}"><small>新規追加時は自動設定されます。</small></label><label><span>バナー画像URL<span class="optional">任意</span></span><input name="banner_url" type="text" inputmode="url" autocapitalize="none" spellcheck="false" pattern="${BANNER_URL_PATTERN}" title="https:// または ./assets/ で始まる形で入力してください。" value="${escapeHtml(item.banner_url)}" placeholder="例：https://…"></label><label class="banner-upload"><span>バナー画像をアップロード<span class="optional">任意</span></span><input name="banner_file" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><small>画像を選ぶとURLより優先します（2MB以下）。</small></label><div class="form-grid"><label>ジャンル<input name="genre" required value="${escapeHtml(item.genre)}"></label><label>曲名<input name="title" required value="${escapeHtml(item.title)}"></label></div><label>アーティスト<input name="artist" required value="${escapeHtml(item.artist)}"></label>${(() => {
      const wiki = new Map(
        (item.wiki_difficulties || []).map((row) => [String(row.chart || "").toUpperCase(), row.difficulty_text || ""]),
      );
      return `<div class="master-levels chart-levels">${CHART_LEVEL_FIELDS.map(
        ([label, key]) =>
          `<label><span class="chart-tag ${label.toLowerCase()}">${CHART_LABELS[label]}</span><input name="${key}" aria-label="${CHART_LABELS[label]}のレベル" type="number" min="1" max="50" value="${item[key] || ""}" placeholder="なし">${item.id ? `<small class="master-wiki-value">Wiki：${escapeHtml(wiki.get(label) || "－")}</small>` : ""}</label>`,
      ).join(
        "",
      )}</div>${item.id ? `<small class="master-wiki-note">Wiki難易度はwiki同期で自動更新されます。</small>` : ""}`;
    })()}<label>カテゴリ<select name="version_id"><option value="">未設定</option>${versions.map((x) => `<option value="${x.id}" ${x.id === item.version_id ? "selected" : ""}>${escapeHtml(x.name)}</option>`).join("")}</select></label>`;
  }
  $("#adminEditForm .error").textContent = "";
  $("#adminEditDialog").showModal();
}

export function initAdminEditor() {
  $("#adminAddButton").addEventListener("click", () =>
    openAdminEditor(currentAdminTab() === "versions" ? "version" : "song"),
  );
  $("#adminEditForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const raw = Object.fromEntries(new FormData(event.currentTarget)),
      errorBox = event.currentTarget.querySelector(".error");
    try {
      if (adminEdit.kind === "version") {
        const url = String(raw.sync_path || "").trim();
        let syncPath = "";
        if (url) {
          const source = new URL(url);
          const match = source.pathname.match(/^\/game\/popn\/(popn[0-9]+)(?:\/.*)?$/);
          if (source.origin !== "https://p.eagate.573.jp" || !match)
            throw new Error("公式サイトURLは https://p.eagate.573.jp/game/popn/popn番号/ 以下を指定してください。");
          syncPath = `/game/popn/${match[1]}/`;
        }
        await saveVersion(
          {
            ...raw,
            sync_path: syncPath,
            is_current: event.currentTarget.elements.is_current.checked,
            is_active: event.currentTarget.elements.is_active.checked,
          },
          adminEdit.item.id,
        );
        invalidateUserCache();
        state.scoreDataDirty = true;
        state.gameVersions = [];
      } else {
        const file = event.currentTarget.elements.banner_file?.files?.[0];
        if (file) raw.banner_url = await uploadSongBanner(file);
        await saveSong(raw, adminEdit.item.id);
        invalidateUserCache();
        state.scoreDataDirty = true;
      }
      $("#adminEditDialog").close();
      await refreshGameVersions(adminEdit.kind === "version");
      await renderAdmin();
    } catch (error) {
      errorBox.textContent = error.message || error;
    }
  });
}
