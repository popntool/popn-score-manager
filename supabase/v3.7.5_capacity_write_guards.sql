-- v3.7.5 production function replacements. NO existing score rows deleted.
-- Apply before frontend. Original privileges, signatures and scoring expressions retained.
-- Fails atomically on a different production function body. Re-run safe.
BEGIN;
DO $check$
DECLARE item record; actual text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('public.sync_my_scores(jsonb)','48d429b8ae09e4331519755b7e2282e7','9925c1d23fd488c9ce1d08ef869815b1'),
    ('public.sync_my_scores_v31(jsonb,uuid,text)','d3f6e1da4648930d00ddad7650585771','71e4aa7f01463c609cd125751fcf391d'),
    ('public.sync_my_scores_v320(jsonb,uuid,text)','e321a0e0bf79564a3dcce090ea4e879b','6bd6c6116daca9406b78e880fbff04a6'),
    ('public.save_manual_score_v3(uuid,text,integer,integer,text,text,text)','d01f9740bf60c561d32304f65888c830','237a9a7cdff1fde45213581a42dedbef'),
    ('public.save_manual_score_v31(uuid,text,integer,integer,text,text,text,uuid)','dbbc1b2cac57b7d78f177ee6ad05db02','e8705e98d07eb7c66503b46e80519dce'),
    ('public.save_manual_score_v320(uuid,text,integer,integer,text,text,text,text,uuid)','dc0f191d3a2de7d99b28a902147a60d2','f780f2918737162a00911db0749a96d6'),
    ('public.save_my_psr_summary_v3379(uuid,numeric)','7ee351c48c8f7ab221374864cb511e1a','c1a684e5ae264fa48684b001faa7068f'),
    ('public.refresh_admin_user_score_stats_for_users(uuid[])','d2d96bddf048afbe673331f27347b5aa','8bd401f2d4682c6b96d3e77e0405942e'),
    ('public.invalidate_user_summary_from_score()','18eccf0ec0a64ce74f576fa44b65128b','f13ab5ef3a848ab1870dc1d575dde754'),
    ('public.invalidate_user_summary_from_version_score()','b2b80bfbcc4710e9bc2b3b97bd0f2741','37b1a08f0ea09faedabf91911a2bbb0e'),
    ('public.rival_song_scores(uuid,text)','ef418fecb706adf7a385bebdabdfa02a','0a1ca96a9dc4e3781a7b75699bd79cbb')
  ) AS expected(signature,old_hash,new_hash)
  LOOP
    SELECT md5(replace(p.prosrc,chr(13)||chr(10),chr(10))) INTO actual
    FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(item.signature);
    IF actual IS NULL OR actual NOT IN (item.old_hash,item.new_hash) THEN
      RAISE EXCEPTION 'PCM v3.7.5: unexpected definition: %',item.signature;
    END IF;
  END LOOP;
END;
$check$;

CREATE OR REPLACE FUNCTION public.pcm_is_empty_sync_score_v375(p_row public.user_scores)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT (p_row).source='sync'
    AND (p_row).score=0 AND (p_row).official_score=0
    AND (p_row).manual_history_score=0 AND (p_row).version_score=0
    AND (p_row).medal_code='none' AND (p_row).rank_code='none'
    AND (p_row).current_clear_status='unplayed'
    AND (p_row).current_medal_code='none' AND (p_row).current_medal_manual=false;
$function$;

CREATE OR REPLACE FUNCTION public.sync_my_scores(p_records jsonb)
 RETURNS TABLE(saved integer, unmatched integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_saved integer:=0;
  v_total integer:=0;
begin
  if auth.uid() is null then raise exception 'login required'; end if;

  select count(*) into v_total
  from jsonb_to_recordset(p_records) x(score integer,version_score integer,current_clear_status text,medal_code text,rank_code text)
  where coalesce(x.score,0)>0 or coalesce(x.version_score,0)>0
     or coalesce(nullif(lower(x.medal_code),'none'),'')<>''
     or coalesce(nullif(lower(x.rank_code),'none'),'')<>''
     or lower(coalesce(x.current_clear_status,''))='unplayed';

  -- Song master levels are managed through the request/approval workflow.

  with input as materialized (
    select * from jsonb_to_recordset(p_records) x(
      master_key text,genre text,title text,artist text,chart text,level smallint,
      score integer,version_score integer,current_clear_status text,medal_code text,rank_code text
    ) where coalesce(score,0)>0 or coalesce(version_score,0)>0
       or coalesce(nullif(lower(medal_code),'none'),'')<>''
       or coalesce(nullif(lower(rank_code),'none'),'')<>''
       or lower(coalesce(current_clear_status,''))='unplayed'
  ), unresolved as materialized (
    select x.* from input x
    where not exists(select 1 from public.songs s where s.master_key=x.master_key)
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.genre)=public.normalize_popn_text(x.genre)
          and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      )
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
        having count(*)=1
      )
  )
  insert into public.song_requests(user_id,genre,title,artist,chart,level,note,status)
  select auth.uid(),trim(x.genre),trim(x.title),trim(x.artist),upper(trim(x.chart)),x.level,
    '公式サイト同期で曲マスター未登録','pending'
  from unresolved x
  where coalesce(trim(x.genre),'')<>'' and coalesce(trim(x.title),'')<>'' and coalesce(trim(x.artist),'')<>''
    and upper(trim(x.chart)) in('LIGHT','NORMAL','HYPER','EX') and x.level between 1 and 50
    and not exists(
      select 1 from public.song_requests r
      where r.user_id=auth.uid() and r.status='pending'
        and public.normalize_popn_text(r.genre)=public.normalize_popn_text(x.genre)
        and public.normalize_popn_text(r.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(replace(r.artist, '＠', '@'))=public.normalize_popn_text(replace(x.artist, '＠', '@'))
        and upper(r.chart)=upper(trim(x.chart)) and r.level=x.level
    );

  -- 未登録曲のスコアは正式なuser_scoresへ入れず、所有者ごとに仮保存する。
  -- 照合条件は上の登録依頼生成と同一。既存の依頼の補足は上書きしない。
  with input as materialized (
    select * from jsonb_to_recordset(p_records) x(
      master_key text,genre text,title text,artist text,chart text,level smallint,
      score integer,version_score integer,current_clear_status text,medal_code text,rank_code text
    ) where coalesce(score,0)>0 or coalesce(version_score,0)>0
       or coalesce(nullif(lower(medal_code),'none'),'')<>''
       or coalesce(nullif(lower(rank_code),'none'),'')<>''
       or lower(coalesce(current_clear_status,''))='unplayed'
  ), unresolved as materialized (
    select x.* from input x
    where not exists(select 1 from public.songs s where s.master_key=x.master_key)
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.genre)=public.normalize_popn_text(x.genre)
          and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      )
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
        having count(*)=1
      )
  )
  insert into public.pending_sync_scores(
    user_id,master_key,genre,title,artist,chart,level,score,version_score,
    current_clear_status,medal_code,rank_code
  )
  select distinct on (x.master_key,upper(trim(x.chart)))
    auth.uid(),x.master_key,trim(x.genre),trim(x.title),trim(x.artist),upper(trim(x.chart)),x.level,
    greatest(0,least(100000,coalesce(x.score,0))),
    greatest(0,least(100000,coalesce(x.version_score,0))),
    case lower(coalesce(x.current_clear_status,''))
      when 'unplayed' then 'unplayed' when 'perfect' then 'perfect'
      when 'full_combo' then 'full_combo' when 'clear' then 'clear' else 'failed' end,
    coalesce(nullif(x.medal_code,''),'none'),coalesce(nullif(x.rank_code,''),'none')
  from unresolved x
  where x.master_key ~ '^[0-9a-f]{64}$'
    and coalesce(trim(x.genre),'')<>'' and coalesce(trim(x.title),'')<>''
    and coalesce(trim(x.artist),'')<>''
    and char_length(x.genre)<=512 and char_length(x.title)<=512 and char_length(x.artist)<=512
    and upper(trim(x.chart)) in ('LIGHT','NORMAL','HYPER','EX') and x.level between 1 and 50
  order by x.master_key,upper(trim(x.chart)),x.version_score desc nulls last,x.score desc nulls last
  on conflict (user_id,master_key,chart) do update set
    genre=excluded.genre,title=excluded.title,artist=excluded.artist,level=excluded.level,
    score=excluded.score,version_score=excluded.version_score,
    current_clear_status=excluded.current_clear_status,
    medal_code=excluded.medal_code,rank_code=excluded.rank_code,updated_at=now()
  where (public.pending_sync_scores.genre,public.pending_sync_scores.title,
         public.pending_sync_scores.artist,public.pending_sync_scores.level,
         public.pending_sync_scores.score,public.pending_sync_scores.version_score,
         public.pending_sync_scores.current_clear_status,public.pending_sync_scores.medal_code,
         public.pending_sync_scores.rank_code)
    is distinct from (excluded.genre,excluded.title,excluded.artist,excluded.level,
      excluded.score,excluded.version_score,excluded.current_clear_status,excluded.medal_code,excluded.rank_code);

  with input as materialized (
    select * from jsonb_to_recordset(p_records) x(
      master_key text,genre text,title text,artist text,chart text,level smallint,
      score integer,version_score integer,current_clear_status text,medal_code text,rank_code text
    ) where coalesce(score,0)>0 or coalesce(version_score,0)>0
       or coalesce(nullif(lower(medal_code),'none'),'')<>''
       or coalesce(nullif(lower(rank_code),'none'),'')<>''
       or lower(coalesce(current_clear_status,''))='unplayed'
  ), resolved as materialized (
    select x.*,coalesce(exact_song.id,identity_song.id,title_artist_song.id) song_id
    from input x
    left join public.songs exact_song on exact_song.master_key=x.master_key
    left join lateral (
      select s.id from public.songs s
      where exact_song.id is null
        and public.normalize_popn_text(s.genre)=public.normalize_popn_text(x.genre)
        and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      limit 1
    ) identity_song on true
    left join lateral (
      select min(s.id::text)::uuid id
      from public.songs s
      where exact_song.id is null and identity_song.id is null
        and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      having count(*)=1
    ) title_artist_song on true
  ), written as (
  insert into public.user_scores(
    user_id,song_id,chart,score,official_score,manual_history_score,version_score,
    current_clear_status,medal_code,rank_code,source
  )
  select auth.uid(),x.song_id,upper(x.chart),
    greatest(greatest(0,least(100000,coalesce(x.score,0))),greatest(0,least(100000,coalesce(x.version_score,0)))),
    greatest(0,least(100000,coalesce(x.score,0))),0,greatest(0,least(100000,coalesce(x.version_score,0))),
    case lower(coalesce(x.current_clear_status,'')) when 'unplayed' then 'unplayed' when 'perfect' then 'perfect' when 'full_combo' then 'full_combo' when 'clear' then 'clear' else 'failed' end,
    coalesce(nullif(x.medal_code,''),'none'),coalesce(nullif(x.rank_code,''),'none'),'sync'
  from resolved x where x.song_id is not null
    and (
      not (
        greatest(0,least(100000,coalesce(x.score,0)))=0
        and greatest(0,least(100000,coalesce(x.version_score,0)))=0
        and lower(coalesce(x.current_clear_status,''))='unplayed'
        and coalesce(nullif(x.medal_code,''),'none')='none'
        and coalesce(nullif(x.rank_code,''),'none')='none'
      )
      or exists (
        select 1 from public.user_scores us
        where us.user_id=auth.uid() and us.song_id=x.song_id and us.chart=upper(x.chart)
      )
    )
  on conflict(user_id,song_id,chart) do update set
    official_score=excluded.official_score,
    version_score=excluded.version_score,
    score=greatest(excluded.official_score,public.user_scores.manual_history_score,excluded.version_score),
    current_clear_status=case
      when excluded.current_clear_status='failed' and public.user_scores.current_clear_status in ('easy','long_off')
        then public.user_scores.current_clear_status
      else excluded.current_clear_status
    end,
    medal_code=excluded.medal_code,rank_code=excluded.rank_code,
    source='sync',updated_at=now()
  where (
    public.user_scores.official_score,
    public.user_scores.version_score,
    public.user_scores.score,
    public.user_scores.current_clear_status,
    public.user_scores.medal_code,
    public.user_scores.rank_code,
    public.user_scores.source
  ) is distinct from (
    excluded.official_score,
    excluded.version_score,
    greatest(excluded.official_score,public.user_scores.manual_history_score,excluded.version_score),
    case when excluded.current_clear_status='failed'
      and public.user_scores.current_clear_status in ('easy','long_off')
      then public.user_scores.current_clear_status else excluded.current_clear_status end,
    excluded.medal_code,
    excluded.rank_code,
    'sync'::text
  )
  returning 1
  )
  -- The UI counts successfully matched/processed charts, including unchanged rows.
  -- The data-modifying CTE runs once even when the UPDATE guard skips every row.
  select count(*)::integer into v_saved from resolved where song_id is not null;

  -- Do not delete song requests during score synchronization.

  return query select v_saved,greatest(0,v_total-v_saved);
end$function$;

CREATE OR REPLACE FUNCTION public.sync_my_scores_v31(p_records jsonb, p_game_version_id uuid, p_source_path text)
 RETURNS TABLE(saved integer, unmatched integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_saved integer:=0;
  v_total integer:=0;
  v_sync_path text;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  select sync_path into v_sync_path from public.game_versions
    where id=p_game_version_id and is_active=true;
  if v_sync_path is null or v_sync_path<>p_source_path
      or p_source_path !~ '^/game/popn/popn[0-9]+/$' then
    raise exception '公式サイトURLとゲームバージョンが一致しません。同期を中止しました。';
  end if;
  if exists(select 1 from public.game_versions where id=p_game_version_id
       and slug='master_cdbb557d24080162a681ae5c') then
    return query select * from public.sync_my_scores(p_records);
    return;
  end if;

  select count(*) into v_total
  from jsonb_to_recordset(p_records) x(score integer,version_score integer,current_clear_status text,medal_code text,rank_code text)
  where coalesce(x.score,0)>0 or coalesce(x.version_score,0)>0
     or coalesce(nullif(lower(x.medal_code),'none'),'')<>''
     or coalesce(nullif(lower(x.rank_code),'none'),'')<>''
     or lower(coalesce(x.current_clear_status,'')) in ('failed','clear','full_combo','perfect');

  -- Song master levels are managed through the request/approval workflow.

  with input as materialized (
    select * from jsonb_to_recordset(p_records) x(
      master_key text,genre text,title text,artist text,chart text,level smallint,
      score integer,version_score integer,current_clear_status text,medal_code text,rank_code text
    ) where coalesce(score,0)>0 or coalesce(version_score,0)>0
       or coalesce(nullif(lower(medal_code),'none'),'')<>''
       or coalesce(nullif(lower(rank_code),'none'),'')<>''
       or lower(coalesce(current_clear_status,'')) in ('failed','clear','full_combo','perfect')
  ), unresolved as materialized (
    select x.* from input x
    where not exists(select 1 from public.songs s where s.master_key=x.master_key)
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.genre)=public.normalize_popn_text(x.genre)
          and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      )
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
        having count(*)=1
      )
  )
  insert into public.song_requests(user_id,genre,title,artist,chart,level,note,status)
  select auth.uid(),trim(x.genre),trim(x.title),trim(x.artist),upper(trim(x.chart)),x.level,
    '公式サイト同期で曲マスター未登録','pending'
  from unresolved x
  where coalesce(trim(x.genre),'')<>'' and coalesce(trim(x.title),'')<>'' and coalesce(trim(x.artist),'')<>''
    and upper(trim(x.chart)) in('LIGHT','NORMAL','HYPER','EX') and x.level between 1 and 50
    and not exists(
      select 1 from public.song_requests r
      where r.user_id=auth.uid() and r.status='pending'
        and public.normalize_popn_text(r.genre)=public.normalize_popn_text(x.genre)
        and public.normalize_popn_text(r.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(replace(r.artist, '＠', '@'))=public.normalize_popn_text(replace(x.artist, '＠', '@'))
        and upper(r.chart)=upper(trim(x.chart)) and r.level=x.level
    );

  -- 未登録曲のスコアは正式なuser_scoresへ入れず、所有者ごとに仮保存する。
  -- 照合条件は上の登録依頼生成と同一。既存の依頼の補足は上書きしない。
  with input as materialized (
    select * from jsonb_to_recordset(p_records) x(
      master_key text,genre text,title text,artist text,chart text,level smallint,
      score integer,version_score integer,current_clear_status text,medal_code text,rank_code text
    ) where coalesce(score,0)>0 or coalesce(version_score,0)>0
       or coalesce(nullif(lower(medal_code),'none'),'')<>''
       or coalesce(nullif(lower(rank_code),'none'),'')<>''
       or lower(coalesce(current_clear_status,'')) in ('failed','clear','full_combo','perfect')
  ), unresolved as materialized (
    select x.* from input x
    where not exists(select 1 from public.songs s where s.master_key=x.master_key)
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.genre)=public.normalize_popn_text(x.genre)
          and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      )
      and not exists(
        select 1 from public.songs s
        where public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
        having count(*)=1
      )
  )
  insert into public.pending_version_scores(
    user_id,game_version_id,master_key,genre,title,artist,chart,level,score,version_score,
    current_clear_status,medal_code,rank_code
  )
  select distinct on (x.master_key,upper(trim(x.chart)))
    auth.uid(),p_game_version_id,x.master_key,trim(x.genre),trim(x.title),trim(x.artist),upper(trim(x.chart)),x.level,
    greatest(0,least(100000,coalesce(x.score,0))),
    greatest(0,least(100000,coalesce(x.version_score,0))),
    case lower(coalesce(x.current_clear_status,''))
      when 'unplayed' then 'unplayed' when 'perfect' then 'perfect'
      when 'full_combo' then 'full_combo' when 'clear' then 'clear' else 'failed' end,
    coalesce(nullif(x.medal_code,''),'none'),coalesce(nullif(x.rank_code,''),'none')
  from unresolved x
  where x.master_key ~ '^[0-9a-f]{64}$'
    and coalesce(trim(x.genre),'')<>'' and coalesce(trim(x.title),'')<>''
    and coalesce(trim(x.artist),'')<>''
    and char_length(x.genre)<=512 and char_length(x.title)<=512 and char_length(x.artist)<=512
    and upper(trim(x.chart)) in ('LIGHT','NORMAL','HYPER','EX') and x.level between 1 and 50
  order by x.master_key,upper(trim(x.chart)),x.version_score desc nulls last,x.score desc nulls last
  on conflict (user_id,game_version_id,master_key,chart) do update set
    genre=excluded.genre,title=excluded.title,artist=excluded.artist,level=excluded.level,
    score=excluded.score,version_score=excluded.version_score,
    current_clear_status=excluded.current_clear_status,
    medal_code=excluded.medal_code,rank_code=excluded.rank_code,updated_at=now()
  where (public.pending_version_scores.genre,public.pending_version_scores.title,
         public.pending_version_scores.artist,public.pending_version_scores.level,
         public.pending_version_scores.score,public.pending_version_scores.version_score,
         public.pending_version_scores.current_clear_status,public.pending_version_scores.medal_code,
         public.pending_version_scores.rank_code)
    is distinct from (excluded.genre,excluded.title,excluded.artist,excluded.level,
      excluded.score,excluded.version_score,excluded.current_clear_status,excluded.medal_code,excluded.rank_code);

  with input as materialized (
    select * from jsonb_to_recordset(p_records) x(
      master_key text,genre text,title text,artist text,chart text,level smallint,
      score integer,version_score integer,current_clear_status text,medal_code text,rank_code text
    ) where coalesce(score,0)>0 or coalesce(version_score,0)>0
       or coalesce(nullif(lower(medal_code),'none'),'')<>''
       or coalesce(nullif(lower(rank_code),'none'),'')<>''
       or lower(coalesce(current_clear_status,'')) in ('failed','clear','full_combo','perfect')
  ), resolved as materialized (
    select x.*,coalesce(exact_song.id,identity_song.id,title_artist_song.id) song_id
    from input x
    left join public.songs exact_song on exact_song.master_key=x.master_key
    left join lateral (
      select s.id from public.songs s
      where exact_song.id is null
        and public.normalize_popn_text(s.genre)=public.normalize_popn_text(x.genre)
        and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      limit 1
    ) identity_song on true
    left join lateral (
      select min(s.id::text)::uuid id
      from public.songs s
      where exact_song.id is null and identity_song.id is null
        and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      having count(*)=1
    ) title_artist_song on true
  ), written as (
  insert into public.user_scores(
    user_id,song_id,chart,score,official_score,manual_history_score,version_score,
    current_clear_status,medal_code,rank_code,source
  )
  select auth.uid(),x.song_id,upper(x.chart),
    greatest(greatest(0,least(100000,coalesce(x.score,0))),greatest(0,least(100000,coalesce(x.version_score,0)))),
    greatest(0,least(100000,coalesce(x.score,0))),0,0,
    'failed',
    coalesce(nullif(x.medal_code,''),'none'),coalesce(nullif(x.rank_code,''),'none'),'sync'
  from resolved x where x.song_id is not null
  on conflict(user_id,song_id,chart) do update set
    official_score=greatest(excluded.official_score,public.user_scores.official_score),
    score=greatest(excluded.official_score,public.user_scores.official_score,public.user_scores.manual_history_score,public.user_scores.version_score),
    medal_code=excluded.medal_code,rank_code=excluded.rank_code,
    source='sync',updated_at=now()
  where (
    public.user_scores.official_score,
    public.user_scores.score,
    public.user_scores.medal_code,
    public.user_scores.rank_code,
    public.user_scores.source
  ) is distinct from (
    greatest(excluded.official_score,public.user_scores.official_score),
    greatest(excluded.official_score,public.user_scores.official_score,public.user_scores.manual_history_score,public.user_scores.version_score),
    excluded.medal_code,
    excluded.rank_code,
    'sync'::text
  )
  returning 1
  )
  -- The UI counts successfully matched/processed charts, including unchanged rows.
  -- The data-modifying CTE runs once even when the UPDATE guard skips every row.
  select count(*)::integer into v_saved from resolved where song_id is not null;

  with input as materialized (
    select * from jsonb_to_recordset(p_records) x(
      master_key text,genre text,title text,artist text,chart text,level smallint,
      score integer,version_score integer,current_clear_status text,medal_code text,rank_code text
    ) where coalesce(score,0)>0 or coalesce(version_score,0)>0
       or coalesce(nullif(lower(medal_code),'none'),'')<>''
       or coalesce(nullif(lower(rank_code),'none'),'')<>''
       or lower(coalesce(current_clear_status,'')) in ('failed','clear','full_combo','perfect')
  ), resolved as materialized (
    select x.*,coalesce(exact_song.id,identity_song.id,title_artist_song.id) song_id
    from input x
    left join public.songs exact_song on exact_song.master_key=x.master_key
    left join lateral (
      select s.id from public.songs s
      where exact_song.id is null
        and public.normalize_popn_text(s.genre)=public.normalize_popn_text(x.genre)
        and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      limit 1
    ) identity_song on true
    left join lateral (
      select min(s.id::text)::uuid id
      from public.songs s
      where exact_song.id is null and identity_song.id is null
        and public.normalize_popn_text(s.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(s.artist)=public.normalize_popn_text(replace(x.artist, '＠', '@'))
      having count(*)=1
    ) title_artist_song on true
  )
  insert into public.user_version_scores(
    user_id,song_id,chart,game_version_id,version_score,current_clear_status
  )
  select distinct on (x.song_id,upper(x.chart))
    auth.uid(),x.song_id,upper(x.chart),p_game_version_id,
    greatest(0,least(100000,coalesce(x.version_score,0))),
    case lower(coalesce(x.current_clear_status,''))
      when 'unplayed' then 'unplayed' when 'perfect' then 'perfect'
      when 'full_combo' then 'full_combo' when 'clear' then 'clear' else 'failed' end
  from resolved x
  where x.song_id is not null
    and NOT (
      coalesce(x.version_score,0)=0
      and lower(coalesce(x.current_clear_status,'')) = 'unplayed'
      and coalesce(nullif(lower(x.medal_code),'none'),'') = ''
      and coalesce(nullif(lower(x.rank_code),'none'),'') = ''
    )
    -- Do not create a missing unplayed slot solely because historical medals exist.
    and (
      greatest(0,least(100000,coalesce(x.version_score,0)))<>0
      or lower(coalesce(x.current_clear_status,''))<>'unplayed'
      or exists (
        select 1 from public.user_version_scores vs
        where vs.user_id=auth.uid() and vs.song_id=x.song_id
          and vs.chart=upper(x.chart) and vs.game_version_id=p_game_version_id
      )
    )
  order by x.song_id,upper(x.chart),x.version_score desc nulls last,x.score desc nulls last
  on conflict(user_id,song_id,chart,game_version_id) do update set
    version_score=excluded.version_score,
    current_clear_status=case when excluded.current_clear_status='failed'
      and public.user_version_scores.current_clear_status in ('easy','long_off')
      then public.user_version_scores.current_clear_status
      else excluded.current_clear_status end,
    updated_at=now()
  where (
    public.user_version_scores.version_score,
    public.user_version_scores.current_clear_status
  ) is distinct from (
    excluded.version_score,
    case when excluded.current_clear_status='failed'
      and public.user_version_scores.current_clear_status in ('easy','long_off')
      then public.user_version_scores.current_clear_status
      else excluded.current_clear_status end
  );

  -- Do not delete song requests during score synchronization.

  return query select v_saved,greatest(0,v_total-v_saved);
end$function$;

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
 return query select coalesce(v_saved,0),coalesce(v_unmatched,0);
end$function$;

CREATE OR REPLACE FUNCTION public.save_manual_score_v3(p_song_id uuid, p_chart text, p_history_score integer, p_version_score integer, p_medal_code text, p_rank_code text, p_current_clear_status text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_history integer:=greatest(0,least(100000,coalesce(p_history_score,0)));
  v_version integer:=greatest(0,least(100000,coalesce(p_version_score,0)));
  v_status text:=case lower(coalesce(p_current_clear_status,''))
    when 'unplayed' then 'unplayed'
    when 'easy' then 'easy'
    when 'long_off' then 'long_off'
    when 'perfect' then 'perfect'
    when 'full_combo' then 'full_combo'
    when 'clear' then 'clear'
    else 'failed'
  end;
begin
  if auth.uid() is null then raise exception 'login required';end if;
  insert into public.user_scores(
    user_id,song_id,chart,score,official_score,manual_history_score,version_score,
    current_clear_status,medal_code,rank_code,source
  ) values(
    auth.uid(),p_song_id,upper(p_chart),greatest(v_history,v_version),0,v_history,v_version,
    v_status,coalesce(nullif(p_medal_code,''),'none'),coalesce(nullif(p_rank_code,''),'E'),'manual'
  )
  on conflict(user_id,song_id,chart) do update
    set manual_history_score=excluded.manual_history_score,
        version_score=excluded.version_score,
        score=greatest(public.user_scores.official_score,excluded.manual_history_score,excluded.version_score),
        current_clear_status=excluded.current_clear_status,
        medal_code=excluded.medal_code,rank_code=excluded.rank_code,source='manual',updated_at=now()
    where (public.user_scores.manual_history_score,public.user_scores.version_score,
           public.user_scores.score,public.user_scores.current_clear_status,
           public.user_scores.medal_code,public.user_scores.rank_code,public.user_scores.source)
      is distinct from (excluded.manual_history_score,excluded.version_score,
        greatest(public.user_scores.official_score,excluded.manual_history_score,excluded.version_score),
        excluded.current_clear_status,excluded.medal_code,excluded.rank_code,'manual'::text);
  return true;
end$function$;

CREATE OR REPLACE FUNCTION public.save_manual_score_v31(p_song_id uuid, p_chart text, p_history_score integer, p_version_score integer, p_medal_code text, p_rank_code text, p_current_clear_status text, p_game_version_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_history integer:=greatest(0,least(100000,coalesce(p_history_score,0)));
 v_version integer:=greatest(0,least(100000,coalesce(p_version_score,0)));
 v_status text:=case lower(coalesce(p_current_clear_status,''))
  when 'unplayed' then 'unplayed' when 'easy' then 'easy'
  when 'long_off' then 'long_off' when 'perfect' then 'perfect'
  when 'full_combo' then 'full_combo' when 'clear' then 'clear' else 'failed' end;
 v_high boolean;
begin
 if auth.uid() is null then raise exception 'login required'; end if;
 select slug='master_cdbb557d24080162a681ae5c' into v_high
 from public.game_versions where id=p_game_version_id and is_active=true;
 if v_high is null then raise exception '保存先のゲームバージョンが無効です。'; end if;
 if p_chart not in ('LIGHT','NORMAL','HYPER','EX') or not exists(
    select 1 from public.songs where id=p_song_id) then raise exception '譜面が不正です。'; end if;
 if v_high then
   perform public.save_manual_score_v3(p_song_id,p_chart,v_history,v_version,
      p_medal_code,p_rank_code,v_status);
 else
   insert into public.user_scores(user_id,song_id,chart,score,official_score,
     manual_history_score,version_score,current_clear_status,medal_code,rank_code,source)
   values(auth.uid(),p_song_id,p_chart,greatest(v_history,v_version),0,
     greatest(v_history,v_version),0,'failed',coalesce(nullif(p_medal_code,''),'none'),
     coalesce(nullif(p_rank_code,''),'E'),'manual')
   on conflict(user_id,song_id,chart) do update set
     manual_history_score=greatest(public.user_scores.manual_history_score,excluded.manual_history_score),
     score=greatest(public.user_scores.official_score,public.user_scores.manual_history_score,excluded.manual_history_score,
         public.user_scores.version_score,v_version),
     medal_code=excluded.medal_code,rank_code=excluded.rank_code,
     source='manual',updated_at=now()
   where (public.user_scores.manual_history_score,public.user_scores.score,
          public.user_scores.medal_code,public.user_scores.rank_code,public.user_scores.source)
     is distinct from (
       greatest(public.user_scores.manual_history_score,excluded.manual_history_score),
       greatest(public.user_scores.official_score,public.user_scores.manual_history_score,excluded.manual_history_score,
                public.user_scores.version_score,v_version),
       excluded.medal_code,excluded.rank_code,'manual'::text);
 end if;
 insert into public.user_version_scores(user_id,song_id,chart,game_version_id,
     version_score,current_clear_status)
 values(auth.uid(),p_song_id,p_chart,p_game_version_id,v_version,v_status)
 on conflict(user_id,song_id,chart,game_version_id) do update set
   version_score=excluded.version_score,current_clear_status=excluded.current_clear_status,
   updated_at=now()
 where (public.user_version_scores.version_score,public.user_version_scores.current_clear_status)
   is distinct from (excluded.version_score,excluded.current_clear_status);
 return true;
end$function$;

CREATE OR REPLACE FUNCTION public.save_manual_score_v320(p_song_id uuid, p_chart text, p_history_score integer, p_version_score integer, p_medal_code text, p_rank_code text, p_current_clear_status text, p_current_medal_code text, p_game_version_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_code text:=lower(coalesce(p_current_medal_code,''));
 v_status text;
 v_high boolean;
begin
 if auth.uid() is null then raise exception 'login required'; end if;
 if v_code not in ('none','failed_0_11','failed_12_14','failed_15_16','easy','long_off',
                   'clear_bad_1_5','clear_bad_6_20','clear_bad_21_plus',
                   'fc_1_5','fc_6_20','fc_21_plus','perfect') then
   raise exception '今作メダルが不正です。';
 end if;
 v_status:=public.psm_medal_category(v_code);
 if v_status<>p_current_clear_status then raise exception '今作メダルとクリア状況が一致しません。'; end if;
 perform public.save_manual_score_v31(p_song_id,p_chart,p_history_score,p_version_score,
                                      p_medal_code,p_rank_code,v_status,p_game_version_id);
 update public.user_version_scores
 set current_medal_code=v_code,current_medal_manual=true
 where user_id=auth.uid() and song_id=p_song_id and chart=p_chart and game_version_id=p_game_version_id
   and (current_medal_code,current_medal_manual) is distinct from (v_code,true);
 select slug='master_cdbb557d24080162a681ae5c' into v_high
 from public.game_versions where id=p_game_version_id;
 if v_high then
   update public.user_scores
   set current_medal_code=v_code,current_medal_manual=true
   where user_id=auth.uid() and song_id=p_song_id and chart=p_chart
     and (current_medal_code,current_medal_manual) is distinct from (v_code,true);
 end if;
 return true;
end$function$;

CREATE OR REPLACE FUNCTION public.save_my_psr_summary_v3379(p_game_version_id uuid, p_psr numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_user uuid:=auth.uid();v_highest smallint;v_updated timestamptz;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'ログインが必要です。'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.game_versions WHERE id=p_game_version_id) THEN
  RAISE EXCEPTION 'ゲームバージョンが存在しません。'; END IF;
 IF p_psr IS NULL OR p_psr<0 OR p_psr>1000 OR p_psr<>trunc(p_psr,2) THEN
  RAISE EXCEPTION 'PSR値が不正です。'; END IF;
 -- This is highest clear LEVEL only; PSR is never calculated in SQL.
 SELECT max(CASE us.chart::text
   WHEN 'LIGHT' THEN s.light_level WHEN 'NORMAL' THEN s.normal_level
   WHEN 'HYPER' THEN s.hyper_level WHEN 'EX' THEN s.ex_level
   END)::smallint,max(us.updated_at)
 INTO v_highest,v_updated
 FROM public.user_scores us JOIN public.songs s ON s.id=us.song_id
 WHERE us.user_id=v_user AND lower(coalesce(us.medal_code::text,'none')) IN
  ('perfect','a','fc_1_5','b','fc_6_20','c','fc_21_plus','d',
   'clear_bad_1_5','e','clear_bad_6_20','f','clear_bad_21_plus','g');
 INSERT INTO public.user_summary_cache
  (user_id,game_version_id,pop_class,highest_clear_level,last_clear_updated_at,calculation_revision)
 VALUES(v_user,p_game_version_id,p_psr,v_highest,v_updated,3)
 ON CONFLICT (user_id,game_version_id) DO UPDATE SET
  pop_class=EXCLUDED.pop_class,highest_clear_level=EXCLUDED.highest_clear_level,
  last_clear_updated_at=EXCLUDED.last_clear_updated_at,calculation_revision=3
 WHERE (public.user_summary_cache.pop_class,public.user_summary_cache.highest_clear_level,
        public.user_summary_cache.last_clear_updated_at,public.user_summary_cache.calculation_revision)
   IS DISTINCT FROM (EXCLUDED.pop_class,EXCLUDED.highest_clear_level,EXCLUDED.last_clear_updated_at,3);
 RETURN p_psr;
END $function$;

CREATE OR REPLACE FUNCTION public.refresh_admin_user_score_stats_for_users(p_user_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ids uuid[];
BEGIN
  SELECT array_agg(d.user_id ORDER BY d.user_id)
    INTO v_ids
  FROM (
    SELECT DISTINCT x.user_id
    FROM unnest(coalesce(p_user_ids, ARRAY[]::uuid[])) AS x(user_id)
    WHERE x.user_id IS NOT NULL
  ) AS d;

  IF v_ids IS NULL OR cardinality(v_ids)=0 THEN
    RETURN;
  END IF;

  -- All concurrent refreshes for the same user take the same transaction lock.
  -- The UUID sort order keeps multi-user refreshes deterministic.
  PERFORM pg_advisory_xact_lock(hashtextextended(x.user_id::text, 333::bigint))
  FROM unnest(v_ids) AS x(user_id)
  ORDER BY x.user_id;

  INSERT INTO public.admin_user_score_stats(
    user_id, registered_count, score_sum, last_updated_at
  )
  SELECT
    us.user_id,
    count(*)::bigint,
    coalesce(sum(us.score),0)::bigint,
    max(us.updated_at)::timestamptz
  FROM public.user_scores AS us
  WHERE us.user_id = ANY(v_ids)
    AND NOT public.pcm_is_empty_sync_score_v375(us)
  GROUP BY us.user_id
  ON CONFLICT (user_id) DO UPDATE SET
    registered_count = EXCLUDED.registered_count,
    score_sum = EXCLUDED.score_sum,
    last_updated_at = EXCLUDED.last_updated_at
  WHERE (public.admin_user_score_stats.registered_count,public.admin_user_score_stats.score_sum,
         public.admin_user_score_stats.last_updated_at)
    IS DISTINCT FROM (EXCLUDED.registered_count,EXCLUDED.score_sum,EXCLUDED.last_updated_at);

  DELETE FROM public.admin_user_score_stats AS s
  WHERE s.user_id = ANY(v_ids)
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_scores AS us
      WHERE us.user_id = s.user_id
        AND NOT public.pcm_is_empty_sync_score_v375(us)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.invalidate_user_summary_from_score()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Empty sync-only rows do not contribute to public PSR or highest clear.
    -- Retain the cache for cleanup; real score deletes still invalidate normally.
    IF public.pcm_is_empty_sync_score_v375(OLD::public.user_scores)
       AND NOT EXISTS (SELECT 1 FROM public.user_version_scores vs
          WHERE vs.user_id=OLD.user_id AND vs.song_id=OLD.song_id AND vs.chart=OLD.chart)
    THEN RETURN NULL; END IF;
    DELETE FROM public.user_summary_cache WHERE user_id=OLD.user_id;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM public.user_summary_cache WHERE user_id IN (OLD.user_id,NEW.user_id);
  ELSIF TG_OP = 'INSERT' THEN
    DELETE FROM public.user_summary_cache WHERE user_id=NEW.user_id;
  END IF;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.invalidate_user_summary_from_version_score()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE'
     AND OLD.version_score = 0
     AND OLD.current_clear_status = 'unplayed'
     AND OLD.current_medal_code = 'none'
     AND OLD.current_medal_manual = false
  THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.user_summary_cache
    WHERE user_id=OLD.user_id AND game_version_id=OLD.game_version_id;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM public.user_summary_cache
    WHERE (user_id=OLD.user_id AND game_version_id=OLD.game_version_id)
       OR (user_id=NEW.user_id AND game_version_id=NEW.game_version_id);
  ELSIF TG_OP = 'INSERT' THEN
    DELETE FROM public.user_summary_cache
    WHERE user_id=NEW.user_id AND game_version_id=NEW.game_version_id;
  END IF;

  RETURN NULL;
END;
$function$;

create or replace function public.rival_song_scores(p_song_id uuid,p_chart text)
returns table(user_id uuid,username text,score integer,version_score integer,medal_code text)
language sql stable security definer set search_path=public as $function$
 select p.id,p.username,case when p.rival_scores_public then coalesce(us.score,0) else null end,
 case when p.rival_scores_public then coalesce(us.version_score,0) else null end,
 case when p.rival_medals_public then coalesce(us.medal_code,'none') else null end
 from public.user_favorites f join public.profiles p on p.id=f.favorite_user_id
 left join public.user_scores us on us.user_id=p.id and us.song_id=p_song_id and us.chart=p_chart
 where f.user_id=auth.uid() and (p.rival_scores_public or p.rival_medals_public)
 order by p.username;
$function$;

COMMIT;
