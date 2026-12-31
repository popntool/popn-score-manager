-- 更新履歴を「変わった分だけ」保存する方式にする
-- 利用者とバージョンごとに、最新の1件だけ全譜面のスナップショットを持つ。
-- 古い履歴は「次の履歴との違い」だけを持ち、pcm_history_after(id) で元の全譜面に戻せる。
-- 画面で使う changes・日時・PSR・ポップンクラス・件数は変えない。サイトの変更は不要。
-- 戻した結果が元と完全に一致しない場合は、その履歴を圧縮せずに残す。
-- 前提: 20261231_history_storage.sql が適用済み。違う場合は何も変えずに中断する。再実行しても安全。
-- この手順だけでは保存済みの履歴は変わらない。保存済みの分は末尾のコメントを別途実行する。
BEGIN;
SET LOCAL lock_timeout='5s';
DO $check$
DECLARE actual text;
BEGIN
  SELECT md5(replace(prosrc,chr(13)||chr(10),chr(10))) INTO actual FROM pg_catalog.pg_proc
  WHERE oid=pg_catalog.to_regprocedure('public.pcm_compact_update_history_insert()');
  IF actual IS NULL OR actual NOT IN ('dbb19cadb5ef538abaeb5f37d3915da7','d6f0075e62b56e3b435c4b5532d6f8a8') THEN
    RAISE EXCEPTION 'PCM: unexpected definition: pcm_compact_update_history_insert';
  END IF;
END;
$check$;

ALTER TABLE public.update_histories
  ADD COLUMN IF NOT EXISTS after_ref uuid,      -- after_delta の基準にする、より新しい履歴
  ADD COLUMN IF NOT EXISTS after_delta jsonb,   -- after_ref の保存後データとの違い（null なら after_snapshot が全体）
  ADD COLUMN IF NOT EXISTS before_packed jsonb; -- この履歴の保存前データ（自分の保存後データとの違い）
CREATE INDEX IF NOT EXISTS update_histories_after_ref_idx
  ON public.update_histories(after_ref) WHERE after_ref IS NOT NULL;

-- 差分の形式: [開始位置,件数] は基準データからの連続した写し、オブジェクトはその値そのもの。
CREATE OR REPLACE FUNCTION public.pcm_delta_encode(p_rows jsonb, p_base jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  WITH base AS (
    SELECT x.value, min(x.ord)-1 AS idx
    FROM jsonb_array_elements(p_base) WITH ORDINALITY AS x(value,ord) GROUP BY x.value
  ), hit AS (
    SELECT r.ord, r.value, b.idx, b.idx-r.ord AS grp
    FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS r(value,ord)
    LEFT JOIN base b ON b.value=r.value
  ), part AS (
    SELECT min(ord) AS ord, jsonb_build_array(min(idx),count(*)) AS item
    FROM (SELECT h.*, ord-row_number() OVER (PARTITION BY grp ORDER BY ord) AS run FROM hit h WHERE idx IS NOT NULL) q
    GROUP BY grp, run
    UNION ALL
    SELECT ord, value FROM hit WHERE idx IS NULL
  )
  SELECT coalesce(jsonb_agg(item ORDER BY ord),'[]'::jsonb) FROM part;
$function$;

CREATE OR REPLACE FUNCTION public.pcm_delta_decode(p_delta jsonb, p_base jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  WITH base AS MATERIALIZED (
    SELECT x.value, x.ord-1 AS idx FROM jsonb_array_elements(p_base) WITH ORDINALITY AS x(value,ord)
  ), item AS (
    SELECT d.ord, d.value, (d.value->>0)::integer AS s, (d.value->>1)::integer AS n
    FROM jsonb_array_elements(p_delta) WITH ORDINALITY AS d(value,ord) WHERE jsonb_typeof(d.value)='array'
  ), cells AS (
    SELECT i.ord, b.idx, b.value FROM item i CROSS JOIN LATERAL generate_series(i.s,i.s+i.n-1) AS g(n) JOIN base b ON b.idx=g.n
    UNION ALL
    SELECT d.ord, 0, d.value FROM jsonb_array_elements(p_delta) WITH ORDINALITY AS d(value,ord)
    WHERE jsonb_typeof(d.value)<>'array'
  )
  SELECT coalesce(jsonb_agg(value ORDER BY ord,idx),'[]'::jsonb) FROM cells;
$function$;

-- v3.7.3 の保存形式（true、または位置番号の配列）で持つ保存前データを、まとめて元に戻す。
CREATE OR REPLACE FUNCTION public.pcm_legacy_before(p_before jsonb, p_after jsonb, p_delta jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT CASE WHEN p_delta IS NULL THEN p_before WHEN p_delta='true'::jsonb THEN p_after
    ELSE public.pcm_delta_decode((SELECT jsonb_agg(CASE WHEN jsonb_typeof(x.value)='number'
        THEN jsonb_build_array(x.value,1) ELSE x.value END ORDER BY x.ord)
      FROM jsonb_array_elements(p_delta) WITH ORDINALITY AS x(value,ord)),p_after) END;
$function$;

-- 差分にできるのは、オブジェクトの配列だけ。それ以外と、元に戻らない場合は null を返す。
CREATE OR REPLACE FUNCTION public.pcm_delta_try(p_rows jsonb, p_base jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO ''
AS $function$
DECLARE d jsonb;
BEGIN
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_typeof(p_base) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) AS x(value) WHERE jsonb_typeof(x.value)<>'object') THEN RETURN NULL; END IF;
  d := public.pcm_delta_encode(p_rows,p_base);
  IF public.pcm_delta_decode(d,p_base) IS DISTINCT FROM p_rows THEN RETURN NULL; END IF;
  RETURN d;
END;
$function$;

-- 履歴の保存後データ（全譜面）を元に戻す。管理者用。
CREATE OR REPLACE FUNCTION public.pcm_history_after(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
DECLARE r record; v_deltas jsonb[]:='{}'; v jsonb; i integer; v_id uuid:=p_id;
BEGIN
  LOOP
    SELECT after_snapshot,after_delta,after_ref INTO r FROM public.update_histories WHERE id=v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'PCM update history: missing base %',v_id; END IF;
    EXIT WHEN r.after_ref IS NULL;
    v_deltas:=v_deltas||r.after_delta; v_id:=r.after_ref;
  END LOOP;
  v:=r.after_snapshot;
  FOR i IN REVERSE coalesce(array_length(v_deltas,1),0)..1 LOOP v:=public.pcm_delta_decode(v_deltas[i],v); END LOOP;
  RETURN v;
END;
$function$;

-- 履歴の保存前データを元に戻す。管理者用。
CREATE OR REPLACE FUNCTION public.pcm_history_before(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO ''
AS $function$
  SELECT CASE WHEN h.before_packed IS NOT NULL
      THEN public.pcm_delta_decode(h.before_packed,public.pcm_history_after(h.id))
    ELSE public.pcm_legacy_before(h.before_snapshot,public.pcm_history_after(h.id),h.before_snapshot_delta) END
  FROM public.update_histories h WHERE h.id=p_id;
$function$;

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
  NEW.after_ref := NULL;
  NEW.after_delta := NULL;
  NEW.before_packed := NULL;
  -- 保存後データから、曲マスターで引ける項目（ジャンル・レベル・バナー）を省く。
  NEW.after_snapshot := public.pcm_slim_history_snapshot(NEW.after_snapshot);
  NEW.before_snapshot := public.pcm_slim_history_snapshot(NEW.before_snapshot);
  -- 前回にあって今回ない譜面の表示用項目は、省いた前回データから来るので曲マスターで補う。
  NEW.changes := public.pcm_fill_history_changes(NEW.changes);
  NEW.before_packed := public.pcm_delta_try(NEW.before_snapshot,NEW.after_snapshot);
  IF NEW.before_packed IS NOT NULL THEN
    NEW.before_snapshot := '[]'::jsonb;
    RETURN NEW;
  END IF;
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

-- p_id の全体データを、より新しい p_ref との差分に置き換える。できない場合は何もしない。
CREATE OR REPLACE FUNCTION public.pcm_history_link(p_id uuid, p_ref uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE o public.update_histories%ROWTYPE; v_ref jsonb; v_after jsonb; v_before jsonb; v_packed jsonb;
BEGIN
  SELECT * INTO o FROM public.update_histories WHERE id=p_id AND after_ref IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT after_snapshot INTO v_ref FROM public.update_histories
  WHERE id=p_ref AND after_ref IS NULL AND user_id=o.user_id AND game_version_id=o.game_version_id
    AND (created_at,id)>(o.created_at,o.id);
  IF NOT FOUND THEN RETURN false; END IF;
  v_after:=public.pcm_delta_try(o.after_snapshot,v_ref);
  IF v_after IS NULL THEN RETURN false; END IF;
  v_packed:=o.before_packed;
  IF v_packed IS NULL THEN
    v_before:=public.pcm_legacy_before(o.before_snapshot,o.after_snapshot,o.before_snapshot_delta);
    -- 保存前データからも、保存後データと同じくジャンル・レベル・バナーを省く。
    v_packed:=public.pcm_delta_try(public.pcm_slim_history_snapshot(v_before),o.after_snapshot);
    IF v_packed IS NULL THEN RETURN false; END IF;
  END IF;
  UPDATE public.update_histories SET after_snapshot='[]'::jsonb,after_ref=p_ref,after_delta=v_after,
    before_snapshot='[]'::jsonb,before_snapshot_delta=NULL,before_packed=v_packed
  WHERE id=p_id;
  RETURN true;
END;
$function$;

-- 新しい履歴を保存したら、1つ前の履歴を差分に置き換える。
CREATE OR REPLACE FUNCTION public.pcm_history_after_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_prev uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text||NEW.game_version_id::text,375));
  SELECT id INTO v_prev FROM public.update_histories
  WHERE user_id=NEW.user_id AND game_version_id=NEW.game_version_id AND after_ref IS NULL
    AND (created_at,id)<(NEW.created_at,NEW.id)
  ORDER BY created_at DESC,id DESC LIMIT 1;
  IF v_prev IS NOT NULL THEN PERFORM public.pcm_history_link(v_prev,NEW.id); END IF;
  RETURN NULL;
END;
$function$;

-- 履歴を消すとき、それを基準にしていた履歴を先につなぎ直す。最新を消した場合は、1つ前が全体データに戻る。
CREATE OR REPLACE FUNCTION public.pcm_history_after_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE c record; r record; v_deltas jsonb[]; v_next uuid; v_live uuid; v_live_after jsonb; v jsonb; d jsonb; i integer;
BEGIN
  FOR c IN SELECT h.id,h.after_ref,h.after_delta,h.user_id,h.game_version_id FROM public.update_histories h
           WHERE h.after_ref IN (SELECT id FROM old_rows)
           ORDER BY h.created_at DESC,h.id DESC  -- 基準は必ず新しい側なので、新しい順に直す
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(c.user_id::text||c.game_version_id::text,375));
    v_deltas:=ARRAY[c.after_delta]; v_next:=c.after_ref; v_live:=NULL; v:=NULL;
    -- 消された履歴をたどり、残っている最初の履歴か、全体データを持つ履歴まで進む。
    LOOP
      SELECT o.after_snapshot,o.after_delta,o.after_ref INTO r FROM old_rows o WHERE o.id=v_next;
      IF NOT FOUND THEN v_live:=v_next; v_live_after:=public.pcm_history_after(v_next); v:=v_live_after; EXIT; END IF;
      IF r.after_ref IS NULL THEN v:=r.after_snapshot; EXIT; END IF;
      v_deltas:=v_deltas||r.after_delta; v_next:=r.after_ref;
    END LOOP;
    FOR i IN REVERSE array_length(v_deltas,1)..1 LOOP v:=public.pcm_delta_decode(v_deltas[i],v); END LOOP;
    d:=NULL;
    IF v_live IS NOT NULL THEN d:=public.pcm_delta_try(v,v_live_after); END IF;
    IF d IS NOT NULL THEN
      UPDATE public.update_histories SET after_ref=v_live,after_delta=d WHERE id=c.id;
    ELSE
      UPDATE public.update_histories SET after_ref=NULL,after_delta=NULL,after_snapshot=v WHERE id=c.id;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.pcm_delta_encode(jsonb,jsonb), public.pcm_delta_decode(jsonb,jsonb),
  public.pcm_delta_try(jsonb,jsonb), public.pcm_legacy_before(jsonb,jsonb,jsonb), public.pcm_history_after(uuid), public.pcm_history_before(uuid),
  public.pcm_history_link(uuid,uuid), public.pcm_history_after_insert(), public.pcm_history_after_delete()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS pcm_history_after_insert ON public.update_histories;
CREATE TRIGGER pcm_history_after_insert AFTER INSERT ON public.update_histories
  FOR EACH ROW EXECUTE FUNCTION public.pcm_history_after_insert();
DROP TRIGGER IF EXISTS pcm_history_after_delete ON public.update_histories;
CREATE TRIGGER pcm_history_after_delete AFTER DELETE ON public.update_histories
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.pcm_history_after_delete();
COMMIT;

-- 保存済みの履歴にも適用する場合（外部バックアップの確認後、linked が 0 になるまで繰り返す）:
/*
WITH pairs AS (
  SELECT id,next_id FROM (
    SELECT id,after_ref,lead(id) OVER w AS next_id FROM public.update_histories
    WINDOW w AS (PARTITION BY user_id,game_version_id ORDER BY created_at,id)) q
  WHERE after_ref IS NULL AND next_id IS NOT NULL
), ready AS (
  -- 古い方から順につなぐ。基準になる側がまだ全体データを持っているうちに処理する。
  SELECT DISTINCT ON (h.user_id,h.game_version_id) p.id,p.next_id
  FROM pairs p JOIN public.update_histories h ON h.id=p.id
  ORDER BY h.user_id,h.game_version_id,h.created_at,h.id
)
SELECT count(*) FILTER (WHERE public.pcm_history_link(id,next_id)) AS linked FROM (SELECT * FROM ready LIMIT 20) t;
*/

-- 元の方式に戻す場合（通常は実行しない）。先に全履歴を全体データへ戻してから、トリガーを外す。
/*
BEGIN;
LOCK TABLE public.update_histories IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE pcm_full ON COMMIT DROP AS
  SELECT id,public.pcm_history_after(id) AS a FROM public.update_histories WHERE after_ref IS NOT NULL;
UPDATE public.update_histories h SET after_snapshot=f.a,after_ref=NULL,after_delta=NULL FROM pcm_full f WHERE h.id=f.id;
DROP TRIGGER pcm_history_after_insert ON public.update_histories;
DROP TRIGGER pcm_history_after_delete ON public.update_histories;
COMMIT;
*/
