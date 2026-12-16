-- OPTIONAL PHASE 2. Run only after phase 1 + frontend + functional checks,
-- external backup of user_scores and confirmation of restoration route.
-- Read-only preview. Rows with ANY version score row are protected from deletion.
SELECT
  count(*) FILTER (WHERE public.pcm_is_empty_sync_score_v375(us)) AS empty_sync_rows,
  count(*) FILTER (WHERE public.pcm_is_empty_sync_score_v375(us)
      AND NOT EXISTS (
        SELECT 1 FROM public.user_version_scores vs
        WHERE vs.user_id=us.user_id AND vs.song_id=us.song_id AND vs.chart=us.chart
      )) AS eligible_rows,
  count(*) FILTER (WHERE public.pcm_is_empty_sync_score_v375(us)
      AND EXISTS (
        SELECT 1 FROM public.user_version_scores vs
        WHERE vs.user_id=us.user_id AND vs.song_id=us.song_id AND vs.chart=us.chart
      )) AS protected_rows,
  pg_size_pretty(pg_database_size(current_database())) AS database_size
FROM public.user_scores us;

-- Export (outside the database, e.g. client pg_dump/CSV) before deleting.
-- SELECT us.* FROM public.user_scores us
-- WHERE public.pcm_is_empty_sync_score_v375(us) ORDER BY us.id;
--
-- Reconcile admin counts/averages once after phase 1 (independent of deletion).
-- Run as a separate query, not together with cleanup; if timeout, report it.
-- SELECT public.refresh_admin_user_score_stats_for_users(
--   ARRAY(
--     SELECT user_id FROM public.admin_user_score_stats
--     UNION
--     SELECT user_id FROM public.user_scores
--   )
-- );

-- After user verifies backup and phase 1, copy ONLY the following transaction.
-- The table locks prevent concurrent inserts/updates of version slots while
-- selecting candidates. Keep the first batch small and use a quiet period.
-- All normal triggers remain enabled. Never run VACUUM FULL in this transaction.
 /*
BEGIN;
SET LOCAL lock_timeout = '3s';
LOCK TABLE public.user_scores, public.user_version_scores IN SHARE ROW EXCLUSIVE MODE;
WITH batch AS MATERIALIZED (
  SELECT us.id
  FROM public.user_scores us
  WHERE public.pcm_is_empty_sync_score_v375(us)
    AND NOT EXISTS (
      SELECT 1 FROM public.user_version_scores vs
      WHERE vs.user_id=us.user_id AND vs.song_id=us.song_id AND vs.chart=us.chart
    )
  ORDER BY us.id
  LIMIT 2000
  FOR UPDATE OF us SKIP LOCKED
), deleted AS (
  DELETE FROM public.user_scores us USING batch
  WHERE us.id=batch.id
    AND public.pcm_is_empty_sync_score_v375(us)
  RETURNING us.id
)
SELECT count(*) AS deleted_rows FROM deleted;
COMMIT;
 */
-- When batches finish, use the initial preview again. Do not delete protected rows.
-- Physical shrink via VACUUM FULL (exclusive lock, temporary disk) only after
-- separate approval/maintenance window and disk check.
