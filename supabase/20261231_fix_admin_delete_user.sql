-- 管理者画面のユーザー削除が、スコアのある利用者で失敗する不具合の修正（2026-12-31）
--
-- スコアの削除に連動する集計用トリガーが、削除中の利用者の行を psm_user_score_revisions に
-- 作ろうとして外部キーのエラーになり、全体が取り消されていた。
-- 本人による削除と同じ手順を pcm_delete_user にまとめ、両方から使う。
-- 先に 20261231_delete_my_account.sql が必要。再実行しても安全。
-- 元に戻すには、admin_delete_user と delete_my_account を以前の定義に戻してから pcm_delete_user を消す。
BEGIN;
SET LOCAL lock_timeout='5s';
-- 権限は呼び出し側で確認する。利用者からは直接呼べない。
CREATE OR REPLACE FUNCTION public.pcm_delete_user(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  -- この利用者について、集計用トリガーの再計算を止める。
  PERFORM set_config('pcm.batch_user',p_id::text,true);
  DELETE FROM public.user_summary_cache WHERE user_id=p_id;
  DELETE FROM public.user_version_scores WHERE user_id=p_id;
  DELETE FROM public.user_scores WHERE user_id=p_id;
  DELETE FROM public.update_histories WHERE user_id=p_id;
  DELETE FROM auth.users WHERE id=p_id;
  RETURN FOUND;
END $f$;
REVOKE ALL ON FUNCTION public.pcm_delete_user(uuid) FROM public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'admin only'; END IF;
  IF p_user_id=auth.uid() THEN RAISE EXCEPTION '自分自身は削除できません。'; END IF;
  IF NOT public.pcm_delete_user(p_user_id) THEN RAISE EXCEPTION 'ユーザーが見つかりません。'; END IF;
  RETURN true;
END $f$;

CREATE OR REPLACE FUNCTION public.delete_my_account(p_password text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_id uuid:=auth.uid(); v_hash text;
BEGIN
  IF v_id IS NULL THEN RAISE EXCEPTION 'ログインが必要です。'; END IF;
  SELECT u.encrypted_password INTO v_hash FROM auth.users u WHERE u.id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'アカウントが見つかりません。'; END IF;
  IF coalesce(v_hash,'')='' OR extensions.crypt(coalesce(p_password,''),v_hash) IS DISTINCT FROM v_hash THEN
    RAISE EXCEPTION 'パスワードが違います。';
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=v_id) THEN
    RAISE EXCEPTION '管理者のアカウントは、ここでは削除できません。';
  END IF;
  RETURN public.pcm_delete_user(v_id);
END $f$;
COMMIT;
