-- PCM v3.7.3: losslessly encode new update-history before snapshots.
-- Existing history rows are NOT rewritten by this migration.
-- Each reference points into the same row's after_snapshot, never another history.
-- Original after_snapshot, changes, counts, timestamps and all existing RLS remain.
-- Re-running this migration is safe.
BEGIN;

ALTER TABLE public.update_histories
  ADD COLUMN IF NOT EXISTS before_snapshot_delta jsonb;

-- Format: null = legacy/uncompressed; JSON true = before equals after;
-- array = zero-based integer indexes into after, interleaved with literal objects.
-- The array retains the original order and duplicates. Non-object legacy inputs
-- are deliberately left uncompressed.
CREATE OR REPLACE FUNCTION public.pcm_encode_history_before(p_before jsonb, p_after jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
DECLARE
  v_delta jsonb;
BEGIN
  IF p_before IS NULL OR p_after IS NULL
     OR jsonb_typeof(p_before) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_after) IS DISTINCT FROM 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_before)=0 THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_before) AS x(value)
             WHERE jsonb_typeof(x.value) IS DISTINCT FROM 'object') THEN
    RETURN NULL;
  END IF;
  IF p_before=p_after THEN RETURN 'true'::jsonb; END IF;

  WITH after_index AS (
    SELECT x.value, min(x.ord)-1 AS idx
    FROM jsonb_array_elements(p_after) WITH ORDINALITY AS x(value,ord)
    GROUP BY x.value
  )
  SELECT jsonb_agg(coalesce(to_jsonb(a.idx),b.value) ORDER BY b.ord)
    INTO v_delta
  FROM jsonb_array_elements(p_before) WITH ORDINALITY AS b(value,ord)
  LEFT JOIN after_index a ON a.value=b.value;

  -- Avoid expanding data that has no useful matches.
  IF v_delta IS NULL OR
     pg_column_size(v_delta)+pg_column_size('[]'::jsonb)>=pg_column_size(p_before) THEN
    RETURN NULL;
  END IF;
  RETURN v_delta;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pcm_decode_history_before(p_before jsonb, p_after jsonb, p_delta jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
DECLARE
  v_decoded jsonb;
BEGIN
  IF p_delta IS NULL THEN RETURN p_before; END IF;
  IF jsonb_typeof(p_after) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'PCM update history: invalid after snapshot';
  END IF;
  IF p_delta='true'::jsonb THEN RETURN p_after; END IF;
  IF jsonb_typeof(p_delta) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'PCM update history: invalid delta format';
  END IF;
  -- Only literal objects and valid, non-negative integer references are permitted.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_delta) AS x(value)
    WHERE CASE jsonb_typeof(x.value)
      WHEN 'object' THEN false
      WHEN 'number' THEN
        (x.value #>> '{}') !~ '^[0-9]+$'
        OR (x.value #>> '{}')::numeric >= jsonb_array_length(p_after)
      ELSE true END
  ) THEN
    RAISE EXCEPTION 'PCM update history: invalid before snapshot reference';
  END IF;
  SELECT coalesce(jsonb_agg(
    CASE jsonb_typeof(x.value)
      WHEN 'number' THEN p_after -> ((x.value #>> '{}')::integer)
      ELSE x.value END ORDER BY x.ord),'[]'::jsonb)
  INTO v_decoded
  FROM jsonb_array_elements(p_delta) WITH ORDINALITY AS x(value,ord);
  RETURN v_decoded;
END;
$function$;

-- These are internal value-only helpers, not public RPC endpoints.
REVOKE ALL ON FUNCTION public.pcm_encode_history_before(jsonb,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pcm_decode_history_before(jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;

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
REVOKE ALL ON FUNCTION public.pcm_compact_update_history_insert() FROM PUBLIC, anon, authenticated;

-- Pure-function self-test in the actual PostgreSQL environment, before enabling
-- the trigger. Failure aborts this whole migration without rewriting any rows.
DO $check$
DECLARE
  a jsonb;
  b jsonb;
  d jsonb;
BEGIN
  a := jsonb_build_array(
    jsonb_build_object('id','alpha','title',repeat('曲',100),'score',90000),
    jsonb_build_object('id','beta','title',repeat('B',100),'score',80000));
  b := jsonb_build_array(a->1,a->0,a->1,jsonb_build_object('id','removed','score',1));
  d := public.pcm_encode_history_before(b,a);
  IF d IS NULL OR d <> '[1,0,1,{"id":"removed","score":1}]'::jsonb
     OR public.pcm_decode_history_before('[]'::jsonb,a,d) IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'PCM update history: ordered delta self-test failed';
  END IF;
  IF public.pcm_encode_history_before(a,a) IS DISTINCT FROM 'true'::jsonb
     OR public.pcm_decode_history_before('[]'::jsonb,a,'true'::jsonb) IS DISTINCT FROM a
     OR public.pcm_decode_history_before(b,a,NULL) IS DISTINCT FROM b
     OR public.pcm_encode_history_before('[1]'::jsonb,a) IS NOT NULL
     OR public.pcm_encode_history_before('[]'::jsonb,a) IS NOT NULL THEN
    RAISE EXCEPTION 'PCM update history: equal/legacy self-test failed';
  END IF;
END;
$check$;

DROP TRIGGER IF EXISTS pcm_compact_update_history_insert ON public.update_histories;
CREATE TRIGGER pcm_compact_update_history_insert
  BEFORE INSERT ON public.update_histories
  FOR EACH ROW EXECUTE FUNCTION public.pcm_compact_update_history_insert();

COMMIT;
