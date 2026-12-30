-- 更新履歴の保存量を減らす（2026-12-31）
-- 履歴1件ごとに全譜面のジャンル・レベル・バナーURLを保存していたのをやめる（song_id で曲マスターから引ける）。
-- 画面で使う changes、曲名、スコア、メダル、ランク、件数、日時は残す。サイトの変更は不要。
-- この手順だけでは保存済みの履歴は変わらない。保存済みの分は末尾のコメントを別途実行する。
-- 本番の関数定義が想定と違う場合は、何も変更せずに中断する。再実行しても安全。
BEGIN;
SET LOCAL lock_timeout='5s';
DO $check$
DECLARE actual text;
BEGIN
  SELECT md5(replace(prosrc,chr(13)||chr(10),chr(10))) INTO actual FROM pg_catalog.pg_proc
  WHERE oid=pg_catalog.to_regprocedure('public.pcm_compact_update_history_insert()');
  IF actual IS NULL OR actual NOT IN ('86e50cbe8ab232f5552bd3f1abf88208','dbb19cadb5ef538abaeb5f37d3915da7') THEN
    RAISE EXCEPTION 'PCM: unexpected definition: pcm_compact_update_history_insert';
  END IF;
END;
$check$;

CREATE OR REPLACE FUNCTION public.pcm_slim_history_snapshot(p_rows jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN p_rows
    ELSE coalesce((SELECT jsonb_agg(CASE WHEN jsonb_typeof(x.value)='object' AND x.value ? 'song_id'
        THEN x.value - '{genre,level,banner_url}'::text[] ELSE x.value END ORDER BY x.ord)
      FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS x(value,ord)),'[]'::jsonb) END;
$function$;

CREATE OR REPLACE FUNCTION public.pcm_fill_history_changes(p_changes jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO ''
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_changes) IS DISTINCT FROM 'array' OR NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_changes) AS e(value)
      WHERE jsonb_typeof(e.value)='object' AND NOT (e.value ? 'banner_url'))
    THEN p_changes
    ELSE (SELECT jsonb_agg(CASE WHEN jsonb_typeof(x.value)='object' AND NOT (x.value ? 'banner_url') AND s.id IS NOT NULL
        THEN jsonb_build_object('genre',s.genre,'banner_url',coalesce(s.banner_url,''),'level',
          CASE x.value->>'chart' WHEN 'LIGHT' THEN s.light_level WHEN 'NORMAL' THEN s.normal_level
            WHEN 'HYPER' THEN s.hyper_level WHEN 'EX' THEN s.ex_level END) || x.value
        ELSE x.value END ORDER BY x.ord)
      FROM jsonb_array_elements(p_changes) WITH ORDINALITY AS x(value,ord)
      LEFT JOIN public.songs s ON s.id::text=x.value->>'song_id') END;
$function$;

REVOKE ALL ON FUNCTION public.pcm_slim_history_snapshot(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pcm_fill_history_changes(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pcm_compact_update_history_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_delta jsonb;
BEGIN
  -- The client continues to submit the original full snapshots; derive the delta
  -- on the server. Never trust caller-supplied references.
  NEW.before_snapshot_delta := NULL;
  -- 保存後データから、曲マスターで引ける項目（ジャンル・レベル・バナー）を省く。
  NEW.after_snapshot := public.pcm_slim_history_snapshot(NEW.after_snapshot);
  NEW.before_snapshot := public.pcm_slim_history_snapshot(NEW.before_snapshot);
  -- 前回にあって今回ない譜面の表示用項目は、省いた前回データから来るので曲マスターで補う。
  NEW.changes := public.pcm_fill_history_changes(NEW.changes);
  v_delta := public.pcm_encode_history_before(NEW.before_snapshot,NEW.after_snapshot);
  IF v_delta IS NOT NULL THEN
    -- Verify the exact logical JSONB before replacing its storage representation.
    IF public.pcm_decode_history_before('[]'::jsonb,NEW.after_snapshot,v_delta)
       IS DISTINCT FROM NEW.before_snapshot THEN
      RAISE EXCEPTION 'PCM update history: before snapshot round-trip failed';
    END IF;
    NEW.before_snapshot_delta := v_delta;
    NEW.before_snapshot := '[]'::jsonb;
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;

-- 保存済みの履歴にも適用する場合（外部バックアップの確認後、20件ずつ remaining が 0 になるまで）:
/*
WITH target AS (
  SELECT id FROM public.update_histories
  WHERE jsonb_typeof(after_snapshot)='array' AND after_snapshot->0 ? 'banner_url'
  ORDER BY id LIMIT 20 FOR UPDATE
), done AS (
  UPDATE public.update_histories h SET after_snapshot=public.pcm_slim_history_snapshot(h.after_snapshot)
  FROM target t WHERE h.id=t.id RETURNING h.id
)
SELECT count(*) AS updated FROM done;
SELECT count(*) AS remaining FROM public.update_histories
WHERE jsonb_typeof(after_snapshot)='array' AND after_snapshot->0 ? 'banner_url';
*/
