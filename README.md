# pop'n Score Manager

pop'n musicのスコア・メダルを管理する非公式Webアプリです。GitHub PagesとSupabaseで動作します。

## ファイル構成

- `index.html`：画面構造
- `css/`：基本、部品、テーマ、スマホ向けスタイル
- `js/app.js`：アプリ起動と画面イベント
- `js/auth.js`：ログイン・新規登録
- `js/scores.js`：スコア登録・同期
- `js/songs.js`：曲検索・曲マスター投入
- `js/users.js`：ユーザー一覧
- `js/admin.js`：管理者画面（曲・バージョン・ユーザー・依頼・報告）
- `js/requests.js`：曲登録依頼・要望・不具合送信
- `js/supabase.js`：Supabase接続
- `js/config.js`：公開用Supabase設定
- `supabase/schema.sql`：初期データベース
- `tools/`：e-amusement用抽出・同期スクリプト

## バージョン番号

`日付（日本時間のYYYYMMDD）＋その日の更新回数（3桁）`で表記します。例：2026年12月31日の1回目は`20261231001`、2回目は`20261231002`。更新回数は日付が変わると`001`に戻ります。

サイトを更新するときは、次の3ファイルの番号をすべて同じ値に変更します。

- `index.html`：`psm-app-version`と、現在の番号が付いた`?v=`
- `js/bootstrap.js`：`VERSION`
- `version.json`：`version`（ファイルを手動でアップロードする場合は最後に反映）

## 初期設定

1. Supabaseで新規プロジェクトを作成します。
2. SQL Editorで`supabase/schema.sql`全体を実行します。
3. 続けて`supabase/v1.0.0_admin.sql`全体を実行します。
4. Authenticationのメール確認を無効にします。
5. Project URLとPublishable/Anon Keyを`js/config.js`へ設定します。
6. GitHub Pagesを`main`ブランチのルートから公開します。

既存環境を更新する場合は、`v0.3.0_version_score.sql`、`v1.0.0_admin.sql`、`v2.0.0_song_master.sql`の順に実行します。v2.0.0では曲マスターを「1譜面1行」から「1曲1行＋4譜面レベル」へ変換します。既存スコアは保持され、手動編集後に再同期した場合も公式値が優先されます。

`service_role key`、データベースパスワード、個人用アクセストークンはGitHubへ登録しないでください。
