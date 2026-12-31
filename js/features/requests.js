import { currentUser } from "../api/auth.js?v=20261231030";
import {
  loadBannerRequestSongs,
  loadFeedbackHistory,
  submitBannerRequest,
  submitFeedback,
  submitSongRequest,
} from "../api/requests.js?v=20261231030";
import { openMenuChild } from "./dialogs.js?v=20261231030";
import { CHART_LEVEL_FIELDS } from "../lib/charts.js?v=20261231030";
import { $, escapeHtml } from "../lib/dom.js?v=20261231030";

async function renderFeedbackHistory() {
  const box = $("#feedbackHistory");
  box.innerHTML = '<div class="empty">読み込み中…</div>';
  try {
    const rows = await loadFeedbackHistory();
    box.innerHTML = rows.length
      ? rows
          .map(
            (x) =>
              `<article class="feedback-history-card"><div class="feedback-card-title"><strong>${x.category === "bug" ? "不具合" : "要望"}</strong><span class="status ${escapeHtml(x.status)}">${x.status === "resolved" ? "解決済み" : x.status === "answered" ? "返信済み" : "受付済み"}</span></div><p>${escapeHtml(x.message)}</p>${x.device_name || x.browser_name ? `<small>機種：${escapeHtml(x.device_name || "－")} / ブラウザ：${escapeHtml(x.browser_name || "－")}</small>` : ""}${x.admin_reply ? `<div class="admin-reply"><small>管理者からの返信</small>${escapeHtml(x.admin_reply)}</div>` : ""}<time>${new Date(x.created_at).toLocaleString("ja-JP")}</time></article>`,
          )
          .join("")
      : '<div class="empty">送信履歴はありません。</div>';
  } catch (error) {
    box.innerHTML = `<p class="error">${escapeHtml(error.message || error)}</p>`;
  }
}

export function initRequests() {
  $("#manualButton").addEventListener("click", async () => {
    if (!(await currentUser())) {
      alert("追加依頼を送るにはログインしてください。");
      return;
    }
    $("#songRequestForm").reset();
    $("#songRequestDialog .error").textContent = "";
    $("#menuDialog").close();
    $("#songRequestDialog").showModal();
  });
  $("#feedbackButton").addEventListener("click", async () => {
    $("#menuDialog").close();
    $("#feedbackDialog").showModal();
    await renderFeedbackHistory();
  });
  $("#sourcesButton").addEventListener("click", () => openMenuChild("#sourcesDialog"));
  $("#supportButton").addEventListener("click", () => openMenuChild("#supportDialog"));
  $("#bannerRequestButton").addEventListener("click", async () => {
    const user = await currentUser();
    if (!user) {
      alert("バナーを送信するにはログインしてください。");
      return;
    }
    const dialog = $("#bannerRequestDialog"),
      form = $("#bannerRequestForm"),
      select = $("#bannerRequestSong"),
      errorBox = form.querySelector(".error");
    form.reset();
    $("#bannerRequestPreview").hidden = true;
    errorBox.textContent = "";
    select.innerHTML = '<option value="">読み込み中…</option>';
    $("#menuDialog").close();
    dialog.showModal();
    try {
      const songs = await loadBannerRequestSongs();
      select.innerHTML = songs.length
        ? '<option value="">曲名を選択してください</option>' +
          songs.map((song) => `<option value="${escapeHtml(song.id)}">${escapeHtml(song.title)}</option>`).join("")
        : '<option value="">送信できる曲がありません</option>';
      select.disabled = !songs.length;
      $("#bannerRequestSubmit").disabled = !songs.length;
    } catch (error) {
      select.innerHTML = '<option value="">曲一覧を取得できませんでした</option>';
      select.disabled = true;
      $("#bannerRequestSubmit").disabled = true;
      errorBox.textContent = error.message || error;
    }
  });
  $("#bannerRequestFile").addEventListener("change", (event) => {
    const file = event.target.files?.[0],
      box = $("#bannerRequestPreview"),
      img = box.querySelector("img");
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    if (!file) {
      box.hidden = true;
      img.removeAttribute("src");
      img.dataset.url = "";
      return;
    }
    const url = URL.createObjectURL(file);
    img.src = url;
    img.dataset.url = url;
    box.hidden = false;
  });
  $("#bannerRequestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget,
      errorBox = form.querySelector(".error"),
      button = $("#bannerRequestSubmit"),
      songId = $("#bannerRequestSong").value,
      file = $("#bannerRequestFile").files?.[0];
    errorBox.textContent = "";
    button.disabled = true;
    try {
      await submitBannerRequest(songId, file);
      form.reset();
      $("#bannerRequestPreview").hidden = true;
      $("#bannerRequestDialog").close();
      alert("バナー画像を管理者へ送信しました。");
    } catch (error) {
      errorBox.textContent = error.message || error;
      button.disabled = false;
    }
  });
  $("#songRequestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget,
      errorBox = form.querySelector(".error"),
      values = Object.fromEntries(new FormData(form)),
      charts = CHART_LEVEL_FIELDS.filter(([, key]) => String(values[key] || "").trim());
    if (!charts.length) {
      errorBox.textContent = "少なくとも1つの譜面レベルを入力してください。";
      return;
    }
    errorBox.textContent = "";
    try {
      const results = [];
      for (const [chart, key] of charts)
        results.push(await submitSongRequest({ ...values, chart, level: values[key] }));
      form.reset();
      $("#songRequestDialog").close();
      alert(
        results.every((result) => result === "merged")
          ? "既存の曲マスターに統合しました。"
          : "登録依頼を送信しました。",
      );
    } catch (error) {
      errorBox.textContent = error.message || error;
    }
  });
  $("#feedbackForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget,
      errorBox = event.currentTarget.querySelector(".error");
    try {
      await submitFeedback(Object.fromEntries(new FormData(form)));
      form.reset();
      await renderFeedbackHistory();
      alert("送信しました。");
    } catch (error) {
      errorBox.textContent = error.message || error;
    }
  });
}
