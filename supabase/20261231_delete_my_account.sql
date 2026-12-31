-- 利用者が自分のアカウントを削除する機能（2026-12-31）
--
-- マイページの「アカウント削除」から呼ぶ。消せるのはログイン中の本人だけで、パスワードも照合する。
-- 管理者は、誤って管理者がいなくなるのを防ぐため削除できない。
-- スコア、履歴、ライバル、依頼、要望・不具合などは auth.users の削除に連動して消える。
-- 件数の多い表は先に消し、pcm.batch_user で集計用トリガーの再計算を止める。
-- 再実行しても安全。元に戻すには DROP FUNCTION public.delete_my_account(text);
BEGIN;
SET LOCAL lock_timeout='5s';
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
  PERFORM set_config('pcm.batch_user',v_id::text,true);
  DELETE FROM public.user_summary_cache WHERE user_id=v_id;
  DELETE FROM public.user_version_scores WHERE user_id=v_id;
  DELETE FROM public.user_scores WHERE user_id=v_id;
  DELETE FROM public.update_histories WHERE user_id=v_id;
  DELETE FROM auth.users WHERE id=v_id;
  RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.delete_my_account(text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text) TO authenticated;
COMMIT;
