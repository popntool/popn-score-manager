-- Read-only verification after phase 1, and before/after repeated sync.
SELECT now() AS measured_at, pg_database_size(current_database()) AS database_bytes,
       pg_size_pretty(pg_database_size(current_database())) AS database_size;

SELECT relname AS table_name, n_live_tup, n_dead_tup, n_tup_ins, n_tup_upd,
       n_tup_del, n_tup_hot_upd, last_autovacuum,
       pg_size_pretty(pg_total_relation_size(relid)) AS total_size
FROM pg_stat_user_tables
WHERE schemaname='public' AND relname IN
 ('user_scores','user_version_scores','user_summary_cache','admin_user_score_stats',
  'update_histories','psr_snapshots')
ORDER BY relname;

SELECT count(*) AS empty_sync_rows
FROM public.user_scores us WHERE public.pcm_is_empty_sync_score_v375(us);

-- Find any foreign-key dependency before considering physical removal.
SELECT conname,conrelid::regclass AS dependent_table,pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE contype='f' AND confrelid='public.user_scores'::regclass;
