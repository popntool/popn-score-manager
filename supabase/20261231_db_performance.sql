-- 同期処理とアクセス権限判定の高速化（2026-12-31）
-- データの行は変更・削除しません。関数・ポリシーの定義だけを置き換えます。
-- 本番の関数定義が想定と違う場合は、何も変更せずに中断します。再実行しても安全です。
--
-- 1) 同期(sync_my_scores_v320)では1曲書くたびに、その利用者の全スコアを数え直していた。
--    数え直しとキャッシュ番号の更新を、1回の呼び出しの最後に1度だけ行う。最終結果は同じ。
-- 2) RLSの auth.uid() / is_admin() を行ごとではなく、問い合わせごとに1回だけ評価する。
--    誰がどの行を読めるか・書けるかは変わらない。
-- 3) 内部用の再集計関数を、未ログインの利用者やサイトから直接呼べないようにする。
BEGIN;
SET LOCAL lock_timeout='5s';
DO $check$
DECLARE item record; actual text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('public.admin_user_score_stats_after_insert()','d9757639b41ec41189b6280f8b6035c0','09db2f990021d0a81006b16000861a97'),
    ('public.psm_user_revision_after_insert()','1cf9f8dae195f42094700fc7157b09e2','1ebbde76b98759504054252204261ef5'),
    ('public.admin_user_score_stats_after_update()','61e889aff623e2d87f0c8287324c5a88','a4fad9f74eab530890832573fce0028e'),
    ('public.psm_user_revision_after_update()','4843ac2e202704750331a6baac3f5ba5','e59ea3b32fb887a2c686e838e72c2c24'),
    ('public.admin_user_score_stats_after_delete()','26c82dca1a774919c2950633d7a15cc2','1a94e4d825b71f4276995993b89bf3da'),
    ('public.psm_user_revision_after_delete()','ad4122d06bada0ef25334adaa2aab674','3795f1f0db201ae53aac6de20fca8500'),
    ('public.sync_my_scores_v320(jsonb,uuid,text)','6bd6c6116daca9406b78e880fbff04a6','21245286570b60026681ec72265dd34e')
  ) AS expected(signature,old_hash,new_hash)
  LOOP
    SELECT md5(replace(p.prosrc,chr(13)||chr(10),chr(10))) INTO actual
    FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(item.signature);
    IF actual IS NULL OR actual NOT IN (item.old_hash,item.new_hash) THEN
      RAISE EXCEPTION 'PCM: unexpected definition: %',item.signature;
    END IF;
  END LOOP;
END;
$check$;

CREATE OR REPLACE FUNCTION public.admin_user_score_stats_after_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ids uuid[];
begin
  select array_agg(distinct user_id) into v_ids from new_rows;
  if v_ids is null then return null; end if;
  -- 同期中は1曲ごとに再集計せず、sync_my_scores_v320 の最後に1回だけ行う。
  if v_ids = array[nullif(current_setting('pcm.batch_user',true),'')::uuid] then
    perform set_config('pcm.batch_stats_dirty','1',true);
    return null;
  end if;
  perform public.refresh_admin_user_score_stats_for_users(v_ids);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.psm_user_revision_after_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare ids uuid[];
begin
  select array_agg(distinct user_id) into ids from new_rows;
  if ids is null then return null; end if;
  if ids = array[nullif(current_setting('pcm.batch_user',true),'')::uuid] then
    perform set_config('pcm.batch_revision_dirty','1',true);
    return null;
  end if;
  perform public.psm_bump_user_revisions(ids);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_user_score_stats_after_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ids uuid[];
begin
  select array_agg(distinct user_id) into v_ids
  from (
    select user_id from old_rows
    union
    select user_id from new_rows
  ) u;
  if v_ids is null then return null; end if;
  -- 同期中は1曲ごとに再集計せず、sync_my_scores_v320 の最後に1回だけ行う。
  if v_ids = array[nullif(current_setting('pcm.batch_user',true),'')::uuid] then
    perform set_config('pcm.batch_stats_dirty','1',true);
    return null;
  end if;
  perform public.refresh_admin_user_score_stats_for_users(v_ids);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.psm_user_revision_after_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare ids uuid[];
begin
  select array_agg(distinct user_id) into ids
  from (select user_id from old_rows union select user_id from new_rows) u;
  if ids is null then return null; end if;
  if ids = array[nullif(current_setting('pcm.batch_user',true),'')::uuid] then
    perform set_config('pcm.batch_revision_dirty','1',true);
    return null;
  end if;
  perform public.psm_bump_user_revisions(ids);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_user_score_stats_after_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ids uuid[];
begin
  select array_agg(distinct user_id) into v_ids from old_rows;
  if v_ids is null then return null; end if;
  -- 同期中は1曲ごとに再集計せず、sync_my_scores_v320 の最後に1回だけ行う。
  if v_ids = array[nullif(current_setting('pcm.batch_user',true),'')::uuid] then
    perform set_config('pcm.batch_stats_dirty','1',true);
    return null;
  end if;
  perform public.refresh_admin_user_score_stats_for_users(v_ids);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.psm_user_revision_after_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare ids uuid[];
begin
  select array_agg(distinct user_id) into ids from old_rows;
  if ids is null then return null; end if;
  if ids = array[nullif(current_setting('pcm.batch_user',true),'')::uuid] then
    perform set_config('pcm.batch_revision_dirty','1',true);
    return null;
  end if;
  perform public.psm_bump_user_revisions(ids);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_my_scores_v320(p_records jsonb, p_game_version_id uuid, p_source_path text)
 RETURNS TABLE(saved integer, unmatched integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_saved integer;
 v_unmatched integer;
 v_record jsonb;
 v_song_id uuid;
 v_chart text;
 v_key text;
 v_code text;
 v_status text;
 v_old_code text;
 v_old_manual boolean;
 v_new_code text;
 v_new_status text;
 v_keep boolean;
 v_high boolean;
 v_score integer;
 v_count integer;
begin
 if auth.uid() is null then raise exception 'login required'; end if;
 if jsonb_typeof(p_records)<>'array' then raise exception 'invalid score records'; end if;
 -- 集計とキャッシュ番号の更新を、この呼び出しの最後の1回にまとめる（この取引の中だけ有効）。
 perform set_config('pcm.batch_stats_dirty','',true);
 perform set_config('pcm.batch_revision_dirty','',true);
 perform set_config('pcm.batch_user',auth.uid()::text,true);
 select x.saved,x.unmatched into v_saved,v_unmatched
 from public.sync_my_scores_v31(p_records,p_game_version_id,p_source_path) x;
 select (slug='master_cdbb557d24080162a681ae5c') into v_high
 from public.game_versions where id=p_game_version_id;

 for v_record in select value from jsonb_array_elements(p_records) as j(value) loop
   v_chart:=upper(trim(coalesce(v_record->>'chart','')));
   if v_chart not in ('LIGHT','NORMAL','HYPER','EX') then continue; end if;
   v_key:=v_record->>'master_key';
   v_song_id:=null;
   select id into v_song_id from public.songs where master_key=v_key limit 1;
   if v_song_id is null then
     -- Only use an identity fallback when it is unambiguous.
     select min(s.id::text)::uuid,count(*) into v_song_id,v_count
     from public.songs s
     where public.normalize_popn_text(s.genre)=public.normalize_popn_text(v_record->>'genre')
       and public.normalize_popn_text(s.title)=public.normalize_popn_text(v_record->>'title')
       and public.normalize_popn_text(s.artist)=public.normalize_popn_text(v_record->>'artist');
     if v_count<>1 then v_song_id:=null; end if;
   end if;
   if v_song_id is null then
     select min(s.id::text)::uuid,count(*) into v_song_id,v_count
     from public.songs s
     where public.normalize_popn_text(s.title)=public.normalize_popn_text(v_record->>'title')
       and public.normalize_popn_text(s.artist)=public.normalize_popn_text(v_record->>'artist');
     if v_count<>1 then v_song_id:=null; end if;
   end if;
   v_status:=lower(coalesce(v_record->>'current_clear_status','failed'));
   if v_status not in ('unplayed','failed','clear','full_combo','perfect') then v_status:='failed'; end if;
   v_score:=greatest(0,least(100000,coalesce(nullif(v_record->>'version_score','')::integer,0)));
   v_code:=public.psm_medal_from_status(v_status,v_score);
   if v_song_id is null then
      -- Pending records retain the basic current medal until their song is approved.
      if v_high then
        update public.pending_sync_scores set current_medal_code=v_code
        where user_id=auth.uid() and master_key=v_key and chart=v_chart
          and current_medal_code is distinct from v_code;
      else
        update public.pending_version_scores set current_medal_code=v_code
        where user_id=auth.uid() and game_version_id=p_game_version_id
          and master_key=v_key and chart=v_chart
          and current_medal_code is distinct from v_code;
      end if;
      continue;
   end if;
   select current_medal_code,current_medal_manual into v_old_code,v_old_manual
   from public.user_version_scores
   where user_id=auth.uid() and song_id=v_song_id and chart=v_chart and game_version_id=p_game_version_id;
   if not found and v_high then
     select current_medal_code,current_medal_manual into v_old_code,v_old_manual
     from public.user_scores where user_id=auth.uid() and song_id=v_song_id and chart=v_chart;
   end if;
   v_keep:=coalesce(v_old_manual,false) and
      (public.psm_medal_category(v_old_code)=v_status
       or (v_status='failed' and v_old_code in ('easy','long_off')));
   v_new_code:=case when v_keep then v_old_code else v_code end;
   v_new_status:=public.psm_medal_category(v_new_code);
   -- Sparse version rows: missing row represents an untouched, unplayed chart.
   -- Preserve manually marked charts and any played/failed state.
   if v_score=0 and v_new_status='unplayed' and v_new_code='none' and not v_keep then
     delete from public.user_version_scores
     where user_id=auth.uid() and song_id=v_song_id
       and chart=v_chart and game_version_id=p_game_version_id
       and version_score=0
       and current_clear_status='unplayed'
       and current_medal_code='none'
       and current_medal_manual=false;
     -- User history table has an independent historical score and must be preserved.
     if v_high then
       update public.user_scores
       set current_clear_status=v_new_status,current_medal_code=v_new_code,
           current_medal_manual=false,updated_at=now()
       where user_id=auth.uid() and song_id=v_song_id and chart=v_chart
         and (current_clear_status,current_medal_code,current_medal_manual)
           is distinct from (v_new_status,v_new_code,false);
     end if;
     continue;
   end if;
   insert into public.user_version_scores(
      user_id,song_id,chart,game_version_id,version_score,current_clear_status,
      current_medal_code,current_medal_manual)
   values(auth.uid(),v_song_id,v_chart,p_game_version_id,v_score,v_new_status,
          v_new_code,v_keep)
   on conflict(user_id,song_id,chart,game_version_id) do update set
      version_score=excluded.version_score,
      current_clear_status=excluded.current_clear_status,
      current_medal_code=excluded.current_medal_code,
      current_medal_manual=excluded.current_medal_manual,
      updated_at=now()
   where (
      public.user_version_scores.version_score,
      public.user_version_scores.current_clear_status,
      public.user_version_scores.current_medal_code,
      public.user_version_scores.current_medal_manual
   ) is distinct from (
      excluded.version_score,excluded.current_clear_status,
      excluded.current_medal_code,excluded.current_medal_manual
   );
   if v_high then
     update public.user_scores
     set current_clear_status=v_new_status,current_medal_code=v_new_code,
         current_medal_manual=v_keep,updated_at=now()
     where user_id=auth.uid() and song_id=v_song_id and chart=v_chart
       and (current_clear_status,current_medal_code,current_medal_manual)
         is distinct from (v_new_status,v_new_code,v_keep);
   end if;
 end loop;
 perform set_config('pcm.batch_user','',true);
 if current_setting('pcm.batch_stats_dirty',true)='1' then
   perform set_config('pcm.batch_stats_dirty','',true);
   perform public.refresh_admin_user_score_stats_for_users(array[auth.uid()]);
 end if;
 if current_setting('pcm.batch_revision_dirty',true)='1' then
   perform set_config('pcm.batch_revision_dirty','',true);
   perform public.psm_bump_user_revisions(array[auth.uid()]);
 end if;
 return query select coalesce(v_saved,0),coalesce(v_unmatched,0);
end$function$;

ALTER POLICY profiles_update_own ON public.profiles
  USING ((id = (select auth.uid())))
  WITH CHECK ((id = (select auth.uid())));
ALTER POLICY admin_users_select_own ON public.admin_users
  USING ((user_id = (select auth.uid())));
ALTER POLICY favorites_select_own ON public.user_favorites
  USING ((user_id = (select auth.uid())));
ALTER POLICY favorites_insert_own ON public.user_favorites
  WITH CHECK ((user_id = (select auth.uid())));
ALTER POLICY favorites_update_own ON public.user_favorites
  USING ((user_id = (select auth.uid())))
  WITH CHECK ((user_id = (select auth.uid())));
ALTER POLICY favorites_delete_own ON public.user_favorites
  USING ((user_id = (select auth.uid())));
ALTER POLICY versions_admin_insert ON public.game_versions
  WITH CHECK ((select public.is_admin()));
ALTER POLICY versions_admin_update ON public.game_versions
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));
ALTER POLICY versions_admin_delete ON public.game_versions
  USING ((select public.is_admin()));
ALTER POLICY song_requests_select ON public.song_requests
  USING (((user_id = (select auth.uid())) OR (select public.is_admin())));
ALTER POLICY song_requests_insert ON public.song_requests
  WITH CHECK ((user_id = (select auth.uid())));
ALTER POLICY song_requests_admin_update ON public.song_requests
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));
ALTER POLICY feedback_select ON public.feedback_reports
  USING (((user_id = (select auth.uid())) OR (select public.is_admin())));
ALTER POLICY feedback_insert ON public.feedback_reports
  WITH CHECK ((user_id = (select auth.uid())));
ALTER POLICY feedback_admin_update ON public.feedback_reports
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));
ALTER POLICY songs_admin_insert ON public.songs
  WITH CHECK ((select public.is_admin()));
ALTER POLICY songs_admin_update ON public.songs
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));
ALTER POLICY songs_admin_delete ON public.songs
  USING ((select public.is_admin()));
ALTER POLICY user_scores_insert_own ON public.user_scores
  WITH CHECK ((user_id = (select auth.uid())));
ALTER POLICY user_scores_update_own ON public.user_scores
  USING ((user_id = (select auth.uid())))
  WITH CHECK ((user_id = (select auth.uid())));
ALTER POLICY user_scores_delete_own ON public.user_scores
  USING ((user_id = (select auth.uid())));
ALTER POLICY feedback_admin_delete ON public.feedback_reports
  USING ((select public.is_admin()));
ALTER POLICY banner_requests_select ON public.banner_requests
  USING (((user_id = (select auth.uid())) OR (select public.is_admin())));
ALTER POLICY banner_requests_admin_update ON public.banner_requests
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));
ALTER POLICY profiles_select_own ON public.profiles
  USING (((id = (select auth.uid())) OR (select public.is_admin())));
ALTER POLICY user_scores_select_own ON public.user_scores
  USING (((user_id = (select auth.uid())) OR (select public.is_admin())));
ALTER POLICY user_version_scores_read_own ON public.user_version_scores
  USING ((user_id = (select auth.uid())));

REVOKE EXECUTE ON FUNCTION public.psm_bump_user_revisions(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_admin_user_score_stats_for_users(uuid[]) FROM PUBLIC, anon, authenticated;

COMMIT;
