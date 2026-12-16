-- v3.7.2: suppress no-op writes during official score synchronization.
-- Based on production definitions exported by the PCM diagnostic on 2026-12-17.
-- No changes to stored rows, table structures, indexes, grants or RPC signatures.
-- Existing manual save, pending records, scoring, matching and sparse-row rules remain.
-- The UI's saved/unmatched counts describe processed/matched records, not actual writes.
-- updated_at advances only for a score row whose persisted values change.
-- All function replacements are atomic. Re-running the same migration is safe.
BEGIN;

-- Stop instead of overwriting a function that has changed since the diagnostic.
DO $check$
DECLARE
  item record;
  actual text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('public.sync_my_scores(jsonb)','07a5a49cc04d031a2dbeec9152b2bd42','48d429b8ae09e4331519755b7e2282e7'),
    ('public.sync_my_scores_v31(jsonb,uuid,text)','80ca1d1d463dd46601fd9f970e390e2c','d3f6e1da4648930d00ddad7650585771'),
    ('public.sync_my_scores_v320(jsonb,uuid,text)','874c1f8ecd9bbccf4a1f02bf87eee3f8','e321a0e0bf79564a3dcce090ea4e879b')
  ) AS expected(signature,old_hash,new_hash)
  LOOP
    SELECT md5(replace(p.prosrc, chr(13) || chr(10), chr(10))) INTO actual FROM pg_catalog.pg_proc p
    WHERE p.oid=pg_catalog.to_regprocedure(item.signature);
    IF actual IS NULL OR actual NOT IN (item.old_hash,item.new_hash) THEN
      RAISE EXCEPTION 'PCM v3.7.2: unexpected production definition: %',item.signature;
    END IF;
  END LOOP;
END;
$check$;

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
    medal_code=excluded.medal_code,rank_code=excluded.rank_code,updated_at=now();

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
    medal_code=excluded.medal_code,rank_code=excluded.rank_code,updated_at=now();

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
        where user_id=auth.uid() and master_key=v_key and chart=v_chart;
      else
        update public.pending_version_scores set current_medal_code=v_code
        where user_id=auth.uid() and game_version_id=p_game_version_id
          and master_key=v_key and chart=v_chart;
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

COMMIT;
