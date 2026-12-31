import { versionNames } from "../../api/admin.js?v=20261231030";
import { requireDb } from "../../api/supabase.js?v=20261231030";
import { loadWikiDifficultiesForSongs } from "../../api/wiki-sync.js?v=20261231030";
import { bannerHtml } from "../song-card.js?v=20261231030";
import { CHART_LABELS, CHART_LEVEL_FIELDS } from "../../lib/charts.js?v=20261231030";
import { $, escapeHtml, pagerControls, scrollPageTo } from "../../lib/dom.js?v=20261231030";

const fmt = (v) => (v ? new Date(v).toLocaleString("ja-JP") : "-"),
  PAGE_SIZE = 50,
  USER_PAGE_SIZE = 30;

const pageSize = () => (tab === "users" ? USER_PAGE_SIZE : PAGE_SIZE);
const REQUEST_KINDS = { song: "曲の追加", chart: "パートの追加", level: "難易度の修正" };
let tab = "master",
  search = "",
  page = 1,
  masterLevel = "ALL",
  masterVersion = "ALL",
  masterChart = "ALL",
  masterBanner = "ALL",
  serverPaged = false,
  serverTotal = 0;

async function rows() {
  const db = requireDb();
  serverPaged = false;
  serverTotal = 0;
  if (tab === "master") {
    const fields =
      "id,master_key,genre,title,artist,banner_url,light_level,normal_level,hyper_level,ex_level,version_id";
    let q = db.from("songs").select(fields, { count: "exact" }).order("title");
    if (search) q = q.or(`title.ilike.%${search}%,genre.ilike.%${search}%,artist.ilike.%${search}%`);
    if (masterVersion === "UNSET") q = q.is("version_id", null);
    else if (masterVersion !== "ALL") q = q.eq("version_id", masterVersion);
    if (masterBanner === "WITH") q = q.not("banner_url", "is", null).neq("banner_url", "");
    else if (masterBanner === "WITHOUT") q = q.or("banner_url.is.null,banner_url.eq.");
    if (masterChart !== "ALL" && masterLevel === "ALL") q = q.not(`${masterChart.toLowerCase()}_level`, "is", null);
    if (masterLevel !== "ALL") {
      const level = Math.max(1, Math.min(50, Number(masterLevel) || 0));
      if (masterChart === "ALL")
        q = q.or(`light_level.eq.${level},normal_level.eq.${level},hyper_level.eq.${level},ex_level.eq.${level}`);
      else q = q.eq(`${masterChart.toLowerCase()}_level`, level);
    }
    const from = (page - 1) * PAGE_SIZE,
      { data, error, count } = await q.range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const names = await versionNames(db),
      list = data || [];
    for (const song of list) song.game_versions = { name: names.get(song.version_id) || "未設定" };
    const wikiBySong = await loadWikiDifficultiesForSongs(list.map((song) => song.id));
    for (const song of list) song.wiki_difficulties = wikiBySong.get(song.id) || [];
    serverPaged = true;
    serverTotal = Number(count) || 0;
    return list;
  }
  if (tab === "versions") {
    const { data, error } = await db.from("game_versions").select("*").order("sort_order");
    if (error) throw error;
    return data || [];
  }
  if (tab === "users") {
    const size = USER_PAGE_SIZE,
      offset = (page - 1) * size,
      { data, error } = await db.rpc("admin_list_users_v3", { p_search: search, p_limit: size, p_offset: offset });
    if (error) throw error;
    const list = data || [];
    serverPaged = true;
    serverTotal = Number(list[0]?.total_count) || 0;
    return list;
  }
  if (tab === "corrections") {
    const { data, error } = await db.rpc("admin_list_sync_corrections", { p_search: search });
    if (error) throw error;
    // The work queue shows only actionable requests. Decided ones stay in the database for audit.
    return (data || []).filter((x) => x.status === "pending");
  }
  if (tab === "feedback") {
    const { data, error } = await db.rpc("admin_list_feedback", { p_search: search });
    if (error) throw error;
    return (data || []).filter(
      (x) => String(x.message || "").trim() && !String(x.message || "").startsWith("[自動報告・曲マスター照合不一致]"),
    );
  }
  if (tab === "banners") {
    const { data, error } = await db.rpc("admin_list_banner_requests", { p_search: search });
    if (error) throw error;
    return (data || []).filter((x) => typeof x.image_path === "string" && x.image_path.trim());
  }
  const { data, error } = await db.rpc("admin_list_song_requests_v2", { p_search: search });
  if (error) throw error;
  return data || [];
}

const chartTag = (chart, level) =>
  `<span class="chart-tag ${escapeHtml(String(chart || "").toLowerCase())}">${escapeHtml(CHART_LABELS[chart] || chart || "－")} ${level}</span>`;

// One tag per chart, with its Wiki difficulty when there is one.
function levels(song) {
  const wiki = new Map(
    (song.wiki_difficulties || []).map((row) => [String(row.chart || "").toUpperCase(), row.difficulty_text]),
  );
  return CHART_LEVEL_FIELDS.filter(([, field]) => song[field])
    .map(
      ([chart, field]) =>
        `<span class="master-song-level">${chartTag(chart, song[field])}${wiki.get(chart) ? `<small>Wiki ${escapeHtml(wiki.get(chart))}</small>` : ""}</span>`,
    )
    .join("");
}

function pager(total) {
  const pages = Math.max(1, Math.ceil(total / pageSize()));
  page = Math.min(page, pages);
  if (pages <= 1) return "";
  return `<nav class="score-pager"><span>${total.toLocaleString("ja-JP")}件</span>${pagerControls(page, pages, "admin-page")}</nav>`;
}

function view(all) {
  const size = pageSize(),
    total = serverPaged ? serverTotal : all.length,
    list = serverPaged ? all : all.slice((page - 1) * size, page * size);
  let html;
  if (tab === "master")
    html = list
      .map(
        (x) =>
          `<article class="admin-card master-song-card">${bannerHtml(x)}<button class="main-button" data-edit-song="${encodeURIComponent(JSON.stringify(x))}">編集</button><div class="master-song-copy"><small>${escapeHtml(x.genre)} / ${escapeHtml(x.artist)}</small><strong>${escapeHtml(x.title)}</strong><small>${escapeHtml(x.game_versions?.name || "カテゴリ未設定")}</small></div><div class="master-song-levels">${levels(x)}</div></article>`,
      )
      .join("");
  else if (tab === "versions")
    html = list
      .map(
        (x) =>
          `<article class="admin-card"><div><strong>${escapeHtml(x.name)}</strong><small>並び順 ${x.sort_order} / ${x.is_current ? "現行" : "過去"} / ${x.is_active ? "有効" : "無効"}</small>${x.sync_path ? `<small>同期元：${escapeHtml(x.sync_path)}</small>` : ""}</div><div class="admin-actions"><button class="main-button" data-edit-version="${encodeURIComponent(JSON.stringify(x))}">編集</button><button class="sub-button danger-button" data-delete-version="${x.id}" data-version-name="${encodeURIComponent(x.name)}">削除</button></div></article>`,
      )
      .join("");
  else if (tab === "corrections")
    html = list
      .map(
        (x) =>
          `<article class="admin-card correction-card"><label class="correction-check"><input type="checkbox" data-correction-check="${escapeHtml(x.fingerprint)}" ${x.status !== "pending" ? "disabled" : ""}></label><div class="correction-main"><strong>${escapeHtml(x.official_title)}</strong><small>公式：${escapeHtml(x.official_genre)} / ${escapeHtml(x.official_artist)}</small><small>状態：${x.status === "pending" ? "未対応" : x.status === "approved" ? "承認済み" : "却下済み"}</small>${(() => {
            const candidates = Array.isArray(x.candidates) ? x.candidates : [];
            if (candidates.length === 1) {
              const c = candidates[0];
              return `<div class="correction-target"><small>登録マスター（候補1件・自動選択）</small><div>${escapeHtml(c.genre)} / ${escapeHtml(c.title)} / ${escapeHtml(c.artist)}</div><input type="hidden" data-correction-song="${escapeHtml(x.fingerprint)}" value="${escapeHtml(c.id)}"></div>`;
            }
            if (!candidates.length) {
              const hints = Array.isArray(x.title_candidates) ? x.title_candidates : [];
              return `<div class="correction-target"><small>登録マスター</small><div>曲名・アーティストが両方一致する曲はありません</div>${hints.length ? `<small>曲名一致の参考候補（アーティスト要確認）：${hints.map((c) => `${escapeHtml(c.genre)} / ${escapeHtml(c.title)} / ${escapeHtml(c.artist)}`).join(" ／ ")}</small>` : ""}<input type="hidden" data-correction-song="${escapeHtml(x.fingerprint)}" value=""></div>`;
            }
            return `<label>登録マスター<select data-correction-song="${escapeHtml(x.fingerprint)}" ${x.status !== "pending" ? "disabled" : ""}><option value="">選択してください</option>${candidates.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.genre)} / ${escapeHtml(c.title)} / ${escapeHtml(c.artist)}</option>`).join("")}</select></label><small>候補が複数あるため対象曲を選択してください。</small>`;
          })()}</div><div class="admin-actions"><button class="main-button" data-correction-decision="approved" data-correction-id="${escapeHtml(x.fingerprint)}" ${x.status !== "pending" || !(x.candidates || []).length ? "disabled" : ""}>承認</button><button class="sub-button" data-correction-decision="rejected" data-correction-id="${escapeHtml(x.fingerprint)}" ${x.status !== "pending" ? "disabled" : ""}>別の曲</button></div></article>`,
      )
      .join("");
  else if (tab === "users")
    html = list
      .map(
        (x) =>
          `<article class="admin-card"><div><strong>${escapeHtml(x.username)}</strong><small>登録 ${x.registered_count}譜面 / 平均 ${x.average_score || 0}</small><small>登録日時：${fmt(x.created_at)}</small><small>最終編集日時：${fmt(x.last_updated_at)}</small></div><div class="admin-actions"><button class="sub-button" data-export-user="${x.user_id}" data-user-name="${encodeURIComponent(x.username)}">登録データCSV</button><button class="sub-button danger-button" data-delete-user="${x.user_id}" data-user-name="${encodeURIComponent(x.username)}">削除</button></div></article>`,
      )
      .join("");
  else if (tab === "banners")
    html = list
      .map((x) => {
        const path = typeof x.image_path === "string" ? x.image_path.trim() : "",
          preview = path
            ? `<img data-banner-preview="${escapeHtml(x.id)}" alt="${escapeHtml(x.title)} のバナー候補">`
            : '<span class="admin-no-image">画像なし</span>',
          approve = path
            ? `<button class="main-button" data-approve-banner="${x.id}" data-banner-path="${encodeURIComponent(path)}">承認</button>`
            : '<button class="main-button" disabled title="画像データが見つかりません">承認</button>';
        return `<article class="admin-card banner-admin-card"><div class="banner-request-admin-main">${preview}<div class="banner-request-admin-copy"><small class="request-kind">バナー登録依頼</small><strong>${escapeHtml(x.title)}</strong><small>${escapeHtml(x.genre)} / ${escapeHtml(x.artist)}</small><small>送信者：${escapeHtml(x.username || "不明")}</small><small>${fmt(x.created_at)}</small>${path ? "" : '<small class="error">画像データが見つかりません。</small>'}</div></div><div class="admin-actions">${approve}<button class="sub-button" data-reject-banner="${x.id}">却下</button></div></article>`;
      })
      .join("");
  else if (tab === "requests")
    html = list
      .map((x) => {
        const level = Number(x.level) || 0,
          users = Number(x.users) || 1,
          names = x.usernames || [],
          change =
            x.kind === "level"
              ? `${chartTag(x.chart, x.current_level)}<span aria-label="から">→</span>${chartTag(x.chart, level)}`
              : chartTag(x.chart, level || "レベル不明");
        return `<article class="admin-card request-card"><div class="request-card-content"><small class="request-kind">${REQUEST_KINDS[x.kind] || ""}${users > 1 ? `・${users}人分` : ""}</small><strong>${escapeHtml(x.title)}</strong><div class="request-chart">${change}</div><small class="request-meta">${escapeHtml(x.genre)} / ${escapeHtml(x.artist)}</small><small class="request-meta">送信者：${escapeHtml(names.slice(0, 3).join("、") || "不明")}${names.length > 3 ? ` ほか${names.length - 3}人` : ""}</small>${(x.notes || []).length ? `<div class="request-note"><small>補足</small><p>${escapeHtml(x.notes.join("\n"))}</p></div>` : ""}<small class="request-meta">${fmt(x.created_at)}</small></div><div class="admin-actions"><button class="main-button" data-approve-request="${x.id}" data-request-level="${level}">承認</button><button data-reject-request="${x.id}" class="sub-button">却下</button></div></article>`;
      })
      .join("");
  else
    html = list
      .map(
        (x) =>
          `<article class="admin-card feedback-admin-card"><div><div class="feedback-card-title"><strong>${x.category === "bug" ? "不具合" : "要望"}</strong><span class="status ${escapeHtml(x.status)}">${x.status === "resolved" ? "解決済み" : x.status === "answered" ? "返信済み" : "未対応"}</span></div><small class="feedback-sender">送信者：${escapeHtml(x.username || "不明")}</small><p>${escapeHtml(x.message)}</p>${x.device_name || x.browser_name ? `<small>機種：${escapeHtml(x.device_name || "－")} / ブラウザ：${escapeHtml(x.browser_name || "－")}</small>` : ""}${x.admin_reply ? `<div class="admin-reply"><small>管理者返信</small>${escapeHtml(x.admin_reply)}</div>` : ""}<small>${fmt(x.created_at)}</small></div><div class="admin-actions"><button class="main-button" data-reply-id="${x.id}">返信</button><button class="sub-button" data-status-table="feedback_reports" data-status-id="${x.id}" data-status="resolved" ${x.status === "resolved" ? "disabled" : ""}>解決済み</button><button class="sub-button danger-button" data-delete-feedback="${x.id}">削除</button></div></article>`,
      )
      .join("");
  return html + pager(total);
}

let adminRenderSequence = 0;
async function loadBannerPreviews(list, sequence) {
  const db = requireDb(),
    bucket = db.storage.from("banner-requests");
  await Promise.all(
    list.map(async (item) => {
      const path = typeof item.image_path === "string" ? item.image_path.trim() : "";
      if (!path) return;
      const { data, error } = await bucket.createSignedUrl(path, 300);
      if (sequence !== adminRenderSequence || tab !== "banners") return;
      const img = document.querySelector(`#adminContent img[data-banner-preview="${item.id}"]`);
      if (!img) return;
      if (error || !data?.signedUrl) {
        img.replaceWith(
          Object.assign(document.createElement("span"), {
            className: "admin-no-image",
            textContent: "画像を表示できません",
          }),
        );
        return;
      }
      img.src = data.signedUrl;
    }),
  );
}

export async function renderAdmin() {
  const sequence = ++adminRenderSequence,
    requestedTab = tab,
    el = document.querySelector("#adminContent");
  el.innerHTML = '<div class="empty">読み込み中…</div>';
  try {
    const list = await rows();
    if (sequence !== adminRenderSequence || requestedTab !== tab) return;
    el.innerHTML = view(list) || '<div class="empty">データがありません。</div>';
    const controls = document.querySelector("#adminCorrectionControls");
    if (controls) controls.hidden = requestedTab !== "corrections";
    if (requestedTab === "banners")
      await loadBannerPreviews(list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), sequence);
  } catch (e) {
    if (sequence !== adminRenderSequence || requestedTab !== tab) return;
    el.innerHTML = `<p class="error">${escapeHtml(e.message || e)}</p>`;
  }
}

export function setAdminTab(v) {
  tab = v;
  page = 1;
  document.querySelectorAll("[data-admin-tab]").forEach((b) => b.classList.toggle("active", b.dataset.adminTab === v));
  document.querySelector("#adminAddButton").hidden = !["master", "versions"].includes(v);
  const wikiButton = document.querySelector("#adminWikiSyncButton");
  if (wikiButton) wikiButton.hidden = v !== "master";
  document.querySelector("#adminMasterFilters").hidden = v !== "master";
  return renderAdmin();
}

export function setAdminSearch(v) {
  search = v.trim();
  page = 1;
  return renderAdmin();
}

export function setAdminMasterFilters({ level, version, chart, banner }) {
  masterLevel = level;
  masterVersion = version;
  masterChart = chart;
  masterBanner = banner;
  page = 1;
  return renderAdmin();
}

export async function setAdminPage(v) {
  page = Math.max(1, Number(v) || 1);
  await renderAdmin();
  if (tab === "users") scrollPageTo($("#adminContent"), () => 12);
}

export function currentAdminTab() {
  return tab;
}
