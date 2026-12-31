-- ユーザー一覧のPSR・最高クリアを、曲マスターの変更や依頼の承認で消さない（2026-12-31）
--
-- 以前は、難易度を変えるとその曲のスコアを持つ全員の集計値(user_summary_cache)を消していた。
-- 集計はサイト側の計算だけが行うため、本人が次に開くまで一覧が「－」になっていた。
-- 本人以外の操作では前の値を残し、本人が次に開いたときに計算し直した値で上書きする。
-- 本人の同期・編集・削除と、曲やスコアの削除では、これまでどおり消す。スコアは変えない。再実行しても安全。
--
-- 元に戻すには、下で足す pcm_keep の行を消し、invalidate_user_summary_from_song の
-- 条件（version_id と各レベルの変更で DELETE）を戻す。
BEGIN;
SET LOCAL lock_timeout='5s';
DO $patch$
DECLARE f text; d text; n text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.invalidate_user_summary_from_score()','public.invalidate_user_summary_from_version_score()'] LOOP
    d:=replace(pg_get_functiondef(f::regprocedure),chr(13)||chr(10),chr(10));
    CONTINUE WHEN d LIKE '%pcm_keep%';
    n:=regexp_replace(d,E'\nBEGIN\n',E'\nBEGIN\n'
      ||E'  -- pcm_keep: 承認など本人以外の操作では、本人が次に開くまで前の集計値を残す。\n'
      ||E'  IF TG_OP<>''DELETE'' AND auth.uid() IS DISTINCT FROM NEW.user_id THEN RETURN NULL; END IF;\n');
    IF n=d THEN RAISE EXCEPTION 'PCM: patch failed: %',f; END IF;
    EXECUTE n;
  END LOOP;
END $patch$;

CREATE OR REPLACE FUNCTION public.invalidate_user_summary_from_song() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  -- pcm_keep: 難易度やカテゴリの変更では消さない。
  IF TG_OP='DELETE' THEN
    DELETE FROM public.user_summary_cache c
    WHERE EXISTS (SELECT 1 FROM public.user_scores us WHERE us.user_id=c.user_id AND us.song_id=OLD.id);
  END IF;
  RETURN NULL;
END $f$;
COMMIT;
