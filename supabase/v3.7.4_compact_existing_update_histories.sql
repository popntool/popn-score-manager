-- PCM v3.7.4 SQL fix: bounded, lossless migration of existing update histories.
-- Prerequisites: v3.7.3 applied and verified external backup available.
-- This setup only creates an administrator-only migration helper; it does not
-- modify any history rows. Execute batches separately in the SQL Editor:
-- SELECT * FROM public.pcm_migrate_history_batch_v374(NULL,10);
-- Use the returned next_cursor for the next call, especially if skipped > 0.
-- Once has_more=false and results have been reviewed, remove the helper:
-- DROP FUNCTION public.pcm_migrate_history_batch_v374(uuid,integer);
BEGIN;

CREATE OR REPLACE FUNCTION public.pcm_migrate_history_batch_v374(
  p_after_id uuid DEFAULT NULL,
  p_batch_size integer DEFAULT 10
)
RETURNS TABLE (
  examined integer,
  migrated integer,
  skipped integer,
  next_cursor uuid,
  has_more boolean,
  total_histories bigint,
  compacted_histories bigint,
  uncompressed_histories bigint,
  database_size text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
SET lock_timeout TO '5s'
AS $function$
DECLARE
  old_row public.update_histories%ROWTYPE;
  new_row public.update_histories%ROWTYPE;
  expected_row public.update_histories%ROWTYPE;
  encoded jsonb;
  v_examined integer := 0;
  v_migrated integer := 0;
  v_skipped integer := 0;
  v_next uuid := p_after_id;
  v_total_before bigint;
  v_total_after bigint;
BEGIN
  IF p_batch_size IS NULL OR p_batch_size<1 OR p_batch_size>20 THEN
    RAISE EXCEPTION 'PCM v3.7.4: batch size must be between 1 and 20';
  END IF;
  IF pg_catalog.to_regprocedure('public.pcm_encode_history_before(jsonb,jsonb)') IS NULL
     OR pg_catalog.to_regprocedure('public.pcm_decode_history_before(jsonb,jsonb,jsonb)') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid='public.update_histories'::regclass
         AND attname='before_snapshot_delta' AND atttypid='jsonb'::regtype
         AND NOT attisdropped
     ) THEN
    RAISE EXCEPTION 'PCM v3.7.4: apply v3.7.3 first';
  END IF;

  -- Only this batch holds the lock. A previous migration still running will
  -- cause a short lock timeout rather than concurrent writes.
  LOCK TABLE public.update_histories IN SHARE ROW EXCLUSIVE MODE;
  IF pg_database_size(current_database()) >= 450::bigint*1024*1024 THEN
    RAISE EXCEPTION 'PCM v3.7.4: database size is too close to the limit; stop and recheck capacity';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid='public.update_histories'::regclass
      AND NOT tgisinternal AND tgenabled<>'D' AND (tgtype::integer & 16)<>0
  ) THEN
    RAISE EXCEPTION 'PCM v3.7.4: unexpected UPDATE trigger on update_histories';
  END IF;

  SELECT count(*) INTO v_total_before FROM public.update_histories;
  FOR old_row IN
    SELECT h.* FROM public.update_histories h
    WHERE h.before_snapshot_delta IS NULL
      AND (p_after_id IS NULL OR h.id>p_after_id)
    ORDER BY h.id LIMIT p_batch_size
  LOOP
    v_examined:=v_examined+1;
    v_next:=old_row.id;
    encoded:=public.pcm_encode_history_before(old_row.before_snapshot,old_row.after_snapshot);
    IF encoded IS NULL THEN
      v_skipped:=v_skipped+1;
      CONTINUE;
    END IF;

    IF public.pcm_decode_history_before('[]'::jsonb,old_row.after_snapshot,encoded)
       IS DISTINCT FROM old_row.before_snapshot THEN
      RAISE EXCEPTION 'PCM v3.7.4: round-trip validation failed for history %',old_row.id;
    END IF;

    expected_row:=old_row;
    expected_row.before_snapshot:='[]'::jsonb;
    expected_row.before_snapshot_delta:=encoded;

    UPDATE public.update_histories h
       SET before_snapshot='[]'::jsonb, before_snapshot_delta=encoded
     WHERE h.id=old_row.id AND h.before_snapshot_delta IS NULL
     RETURNING h.* INTO new_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PCM v3.7.4: candidate changed unexpectedly: %',old_row.id;
    END IF;

    -- Compare whole row after replacing only the two expected fields. This
    -- avoids building huge intermediate JSON objects, and still checks all
    -- existing columns, including any added metadata.
    IF new_row IS DISTINCT FROM expected_row OR
       public.pcm_decode_history_before(new_row.before_snapshot,new_row.after_snapshot,new_row.before_snapshot_delta)
       IS DISTINCT FROM old_row.before_snapshot THEN
      RAISE EXCEPTION 'PCM v3.7.4: stored data or metadata changed unexpectedly: %',old_row.id;
    END IF;
    v_migrated:=v_migrated+1;
  END LOOP;

  SELECT count(*) INTO v_total_after FROM public.update_histories;
  IF v_total_after IS DISTINCT FROM v_total_before THEN
    RAISE EXCEPTION 'PCM v3.7.4: history row count changed';
  END IF;

  RETURN QUERY
  SELECT v_examined,v_migrated,v_skipped,v_next,
      EXISTS (SELECT 1 FROM public.update_histories h
              WHERE h.before_snapshot_delta IS NULL
                          AND (v_next IS NULL OR h.id>v_next)),
      count(*),
      count(*) FILTER (WHERE h.before_snapshot_delta IS NOT NULL),
      count(*) FILTER (WHERE h.before_snapshot_delta IS NULL),
      pg_size_pretty(pg_database_size(current_database()))
    FROM public.update_histories h;
END;
$function$;

-- This is an administrative maintenance helper, not an application RPC.
REVOKE ALL ON FUNCTION public.pcm_migrate_history_batch_v374(uuid,integer) FROM PUBLIC, anon, authenticated;
COMMIT;
