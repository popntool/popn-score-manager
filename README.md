# pop'n Score Manager

pop'n musicのスコア・メダルを管理する非公式Webアプリです。GitHub PagesとSupabaseで動作します。

## ファイル構成

- `index.html`：読み込み画面と、最初に読み込むファイルの一覧
- `partials/`：各画面のHTML
- `css/`：画面ごとのスタイル。複数の画面で使う色は`base.css`、部品は`components.css`、ダイアログの枠は`dialogs.css`
- `js/bootstrap.js`：未ログインの人への紹介を先に表示し、HTMLを並べて`app.js`を起動
- `js/app.js`：各画面の準備と起動時の処理の順番
- `js/session.js`：ログイン状態の確認とスコアの読み込み
- `js/state.js`：複数の画面で共有する値
- `js/version-check.js`：新しいバージョンの確認
- `js/features/`：画面ごとの処理（一覧、絞り込み、スコア編集、同期、ユーザー一覧、各メニューなど）。管理者画面は`js/features/admin/`
- `js/api/`：Supabaseとのやり取り。接続設定は`js/api/config.js`
- `js/images/`：共有用画像の作成
- `js/lib/`：メダル、ランクとポップンクラスの計算、日付、ファイル保存などの共通処理
- `js/eamusement-sync/`：e-amusementの画面で動く同期スクリプト。利用者のブックマークから読み込まれるため、場所とファイル名は変更しない
- `supabase/schema.sql`：初期データベース
- `tools/`：e-amusement用の抽出・同期スクリプトと管理用の道具

## バージョン番号

`日付（日本時間のYYYYMMDD）＋その日の更新回数（3桁）`で表記します。例：2026年12月31日の1回目は`20261231001`、2回目は`20261231002`。更新回数は日付が変わると`001`に戻ります。

サイトを更新するときは、Node.jsで次を実行します。`index.html`、`version.json`、`js/`の中の番号がすべて次の番号にそろいます。

```
node tools/set-version.mjs
```

`js/`のファイルを増減したときも実行してください。最初に読み込むファイルの一覧も更新されます。番号がそろっているかは`node tools/set-version.mjs --check`で確認できます。ファイルを手動でアップロードする場合は、`version.json`を最後に反映してください。

## 初期設定

1. Supabaseで新規プロジェクトを作成します。
2. SQL Editorで`supabase/schema.sql`全体を実行します。
3. 続けて`supabase/v1.0.0_admin.sql`全体を実行します。
4. Authenticationのメール確認を無効にします。
5. Project URLとPublishable/Anon Keyを`js/api/config.js`へ設定します。
6. GitHub Pagesを`main`ブランチのルートから公開します。

既存環境を更新する場合は、`v0.3.0_version_score.sql`、`v1.0.0_admin.sql`、`v2.0.0_song_master.sql`の順に実行します。v2.0.0では曲マスターを「1譜面1行」から「1曲1行＋4譜面レベル」へ変換します。既存スコアは保持され、手動編集後に再同期した場合も公式値が優先されます。

`service_role key`、データベースパスワード、個人用アクセストークンはGitHubへ登録しないでください。
