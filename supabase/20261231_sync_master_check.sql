-- 同期時の曲マスター照合を仕様どおりにする（2026-12-31）
--
-- 曲がマスターにない／該当パートがない → スコアを保留し、管理者へ追加依頼
-- 該当パートの難易度が違う             → スコアを保留し、管理者へ修正依頼
-- 承認すると、同じ依頼をまとめて処理し、待っていた全員のスコアを正式に登録する。
-- 曲マスターを直接編集・取り込みした場合も、条件がそろった保留スコアは自動で登録する。
--
-- 登録済みのスコア(user_scores / user_version_scores)は消さない。再実行しても安全。
-- 元に戻すときは tools/20261231_sync_master_check_rollback_NOT_FOR_IMMEDIATE_EXECUTION.sql。
BEGIN;
SET LOCAL lock_timeout='5s';

DO $check$
DECLARE item record; actual text; marked boolean;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('public.admin_notice_counts_v32()','219bfdfef4b5834c4bb415773ce129f2'),
    ('public.approve_song_request_v2(uuid)','8274fee9c1a2190fd16d6e6b9f4d2dda'),
    ('public.report_sync_review_item(text,text,text,text)','1c7f8ed8b28e5635fc86680b738832a8'),
    ('public.sync_my_scores_v320(jsonb,uuid,text)','21245286570b60026681ec72265dd34e')
  ) AS expected(signature,old_hash)
  LOOP
    SELECT md5(replace(p.prosrc,chr(13)||chr(10),chr(10))),p.prosrc LIKE '%pcm_%' INTO actual,marked
    FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(item.signature);
    IF actual IS NULL OR (actual<>item.old_hash AND NOT marked) THEN
      RAISE EXCEPTION 'PCM: unexpected definition: %',item.signature;
    END IF;
  END LOOP;
END $check$;

-- 難易度0は「不明」。バージョン別の同期では、公式の一覧に難易度が出ない。
ALTER TABLE public.pending_sync_scores DROP CONSTRAINT IF EXISTS pending_sync_scores_level_check;
ALTER TABLE public.pending_sync_scores ADD CONSTRAINT pending_sync_scores_level_check CHECK (level BETWEEN 0 AND 50);
ALTER TABLE public.pending_version_scores DROP CONSTRAINT IF EXISTS pending_version_scores_level_check;
ALTER TABLE public.pending_version_scores ADD CONSTRAINT pending_version_scores_level_check CHECK (level BETWEEN 0 AND 50);
ALTER TABLE public.song_requests DROP CONSTRAINT IF EXISTS song_requests_level_check;
ALTER TABLE public.song_requests ADD CONSTRAINT song_requests_level_check CHECK (level BETWEEN 0 AND 50);
-- 同期が見つけた対象曲（パート追加・難易度修正のとき）。
ALTER TABLE public.song_requests ADD COLUMN IF NOT EXISTS song_id uuid REFERENCES public.songs(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.pcm_chart_level(s public.songs,p_chart text) RETURNS smallint
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  select case p_chart when 'LIGHT' then s.light_level when 'NORMAL' then s.normal_level
    when 'HYPER' then s.hyper_level when 'EX' then s.ex_level end
$f$;

-- 曲の同一判定は1か所にまとめる。公式キー、次に「ジャンル・曲名・アーティスト」の一致。
CREATE OR REPLACE FUNCTION public.pcm_resolve_song(p_key text,p_genre text,p_title text,p_artist text) RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path TO '' AS $f$
declare v_id uuid; v_count integer;
begin
  select id into v_id from public.songs where master_key=p_key;
  if found then return v_id; end if;
  select min(s.id::text)::uuid,count(*) into v_id,v_count from public.songs s
  where public.normalize_popn_text(s.title)=public.normalize_popn_text(p_title)
    and public.normalize_popn_text(s.artist)=public.normalize_popn_text(p_artist)
    and public.normalize_popn_text(s.genre)=public.normalize_popn_text(p_genre);
  return case when v_count=1 then v_id end;
end $f$;

-- 曲マスターと合わない譜面を保留にし、合う譜面だけを返す。同期の最初に呼ぶ。
CREATE OR REPLACE FUNCTION public.pcm_hold_sync_records(p_records jsonb,p_game_version_id uuid,p_high boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
declare
  x record; v_song public.songs; v_id uuid; v_last text; v_level smallint; v_status text; v_score integer;
  v_normal jsonb:='[]'; v_user uuid:=auth.uid();
begin
  for x in
    select r.value rec,r.value->>'master_key' master_key,btrim(coalesce(r.value->>'genre','')) genre,
      btrim(coalesce(r.value->>'title','')) title,btrim(coalesce(r.value->>'artist','')) artist,
      upper(btrim(coalesce(r.value->>'chart',''))) chart,coalesce(nullif(r.value->>'level','')::integer,0) lv,
      coalesce(nullif(r.value->>'score','')::integer,0) score,
      coalesce(nullif(r.value->>'version_score','')::integer,0) version_score,
      lower(coalesce(r.value->>'current_clear_status','')) status,
      coalesce(nullif(r.value->>'medal_code',''),'none') medal,coalesce(nullif(r.value->>'rank_code',''),'none') rank
    from jsonb_array_elements(p_records) with ordinality r(value,n)
    order by r.value->>'master_key',r.n
  loop
    if x.master_key is distinct from v_last or v_last is null then
      v_last:=x.master_key;
      v_id:=public.pcm_resolve_song(x.master_key,x.genre,x.title,x.artist);
      select * into v_song from public.songs where id=v_id;
    end if;
    v_level:=public.pcm_chart_level(v_song,x.chart);
    if v_id is not null and v_level is not null and (x.lv=0 or x.lv=v_level) then
      v_normal:=v_normal||jsonb_build_array(x.rec);
      continue;
    end if;
    -- 保存できる形の記録だけを保留にする。形が壊れた記録は従来どおり未登録として数えるだけ。
    if coalesce(x.master_key,'') !~ '^[0-9a-f]{64}$' or x.chart not in ('LIGHT','NORMAL','HYPER','EX')
      or x.genre='' or x.title='' or x.artist='' or x.lv not between 0 and 50
      or greatest(char_length(x.genre),char_length(x.title),char_length(x.artist))>512
      or not (x.score>0 or x.version_score>0 or lower(x.medal)<>'none' or lower(x.rank)<>'none')
    then continue; end if;

    v_status:=case when x.status in ('unplayed','clear','full_combo','perfect') then x.status else 'failed' end;
    v_score:=greatest(0,least(100000,x.version_score));
    if p_high then
      insert into public.pending_sync_scores as t(user_id,master_key,genre,title,artist,chart,level,score,version_score,
        current_clear_status,current_medal_code,medal_code,rank_code)
      values(v_user,x.master_key,x.genre,x.title,x.artist,x.chart,x.lv,greatest(0,least(100000,x.score)),v_score,
        v_status,public.psm_medal_from_status(v_status,v_score),x.medal,x.rank)
      on conflict(user_id,master_key,chart) do update set genre=excluded.genre,title=excluded.title,artist=excluded.artist,
        level=case when excluded.level=0 then t.level else excluded.level end,
        score=excluded.score,version_score=excluded.version_score,current_clear_status=excluded.current_clear_status,
        current_medal_code=excluded.current_medal_code,medal_code=excluded.medal_code,rank_code=excluded.rank_code,updated_at=now();
    else
      insert into public.pending_version_scores as t(user_id,game_version_id,master_key,genre,title,artist,chart,level,score,version_score,
        current_clear_status,current_medal_code,medal_code,rank_code)
      values(v_user,p_game_version_id,x.master_key,x.genre,x.title,x.artist,x.chart,x.lv,greatest(0,least(100000,x.score)),v_score,
        v_status,public.psm_medal_from_status(v_status,v_score),x.medal,x.rank)
      on conflict(user_id,game_version_id,master_key,chart) do update set genre=excluded.genre,title=excluded.title,artist=excluded.artist,
        level=case when excluded.level=0 then t.level else excluded.level end,
        score=excluded.score,version_score=excluded.version_score,current_clear_status=excluded.current_clear_status,
        current_medal_code=excluded.current_medal_code,medal_code=excluded.medal_code,rank_code=excluded.rank_code,updated_at=now();
    end if;

    -- 本人の未対応の依頼は、同じ譜面につき1件。難易度が分かった・変わったときは書き換える。
    update public.song_requests r set level=x.lv,song_id=v_id
    where r.user_id=v_user and r.status='pending' and r.chart=x.chart and r.note like '公式サイト同期%'
      and public.normalize_popn_text(r.genre)=public.normalize_popn_text(x.genre)
      and public.normalize_popn_text(r.title)=public.normalize_popn_text(x.title)
      and public.normalize_popn_text(r.artist)=public.normalize_popn_text(x.artist)
      and x.lv<>0 and (r.level,r.song_id) is distinct from (x.lv::smallint,v_id);
    if not exists(select 1 from public.song_requests r
      where r.user_id=v_user and r.status='pending' and r.chart=x.chart and (x.lv=0 or r.level=x.lv)
        and public.normalize_popn_text(r.genre)=public.normalize_popn_text(x.genre)
        and public.normalize_popn_text(r.title)=public.normalize_popn_text(x.title)
        and public.normalize_popn_text(r.artist)=public.normalize_popn_text(x.artist)) then
      insert into public.song_requests(user_id,genre,title,artist,chart,level,note,status,song_id)
      values(v_user,x.genre,x.title,x.artist,x.chart,x.lv,
        case when v_id is null then '公式サイト同期で曲マスター未登録'
             when v_level is null then '公式サイト同期でパート未登録'
             else '公式サイト同期で難易度違い' end,'pending',v_id);
    end if;
  end loop;
  return v_normal;
end $f$;

-- 保留スコアのうち、この曲のマスターと条件がそろったものを正式に登録し、済んだ依頼を片付ける。
CREATE OR REPLACE FUNCTION public.pcm_release_pending(p_song_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
declare v_song public.songs; v_ids uuid[]; v_vids uuid[]; v_high uuid;
begin
  select * into v_song from public.songs where id=p_song_id;
  if not found then return 0; end if;
  select id into v_high from public.game_versions where slug='master_cdbb557d24080162a681ae5c';

  select array_agg(p.id) into v_ids from public.pending_sync_scores p
  where (p.master_key=v_song.master_key or public.normalize_popn_text(p.title)=public.normalize_popn_text(v_song.title))
    and public.pcm_chart_level(v_song,p.chart) is not null and p.level in (0,public.pcm_chart_level(v_song,p.chart))
    and public.pcm_resolve_song(p.master_key,p.genre,p.title,p.artist)=p_song_id;
  select array_agg(p.id) into v_vids from public.pending_version_scores p
  where (p.master_key=v_song.master_key or public.normalize_popn_text(p.title)=public.normalize_popn_text(v_song.title))
    and public.pcm_chart_level(v_song,p.chart) is not null and p.level in (0,public.pcm_chart_level(v_song,p.chart))
    and public.pcm_resolve_song(p.master_key,p.genre,p.title,p.artist)=p_song_id;

  if v_ids is not null then
    -- 保留中に手入力された記録のほうが高ければ、下げない。
    insert into public.user_scores as t(user_id,song_id,chart,score,official_score,manual_history_score,version_score,
      current_clear_status,current_medal_code,medal_code,rank_code,source)
    select distinct on (p.user_id,p.chart) p.user_id,p_song_id,p.chart,greatest(p.score,p.version_score),p.score,0,p.version_score,
      p.current_clear_status,p.current_medal_code,p.medal_code,p.rank_code,'sync'
    from public.pending_sync_scores p where p.id=any(v_ids)
    order by p.user_id,p.chart,p.updated_at desc,p.id
    on conflict(user_id,song_id,chart) do update set
      official_score=greatest(t.official_score,excluded.official_score),
      version_score=greatest(t.version_score,excluded.version_score),
      score=greatest(t.official_score,excluded.official_score,t.manual_history_score,t.version_score,excluded.version_score),
      current_clear_status=case when t.version_score>excluded.version_score or (t.current_medal_manual and
          (public.psm_medal_category(t.current_medal_code)=excluded.current_clear_status
            or (excluded.current_clear_status='failed' and t.current_medal_code in ('easy','long_off'))))
        then t.current_clear_status else excluded.current_clear_status end,
      current_medal_code=case when t.version_score>excluded.version_score or (t.current_medal_manual and
          (public.psm_medal_category(t.current_medal_code)=excluded.current_clear_status
            or (excluded.current_clear_status='failed' and t.current_medal_code in ('easy','long_off'))))
        then t.current_medal_code else excluded.current_medal_code end,
      current_medal_manual=t.current_medal_manual and (t.version_score>excluded.version_score
          or public.psm_medal_category(t.current_medal_code)=excluded.current_clear_status
          or (excluded.current_clear_status='failed' and t.current_medal_code in ('easy','long_off'))),
      medal_code=case when excluded.medal_code='none' then t.medal_code else excluded.medal_code end,
      rank_code=case when excluded.rank_code='none' then t.rank_code else excluded.rank_code end,
      source='sync',updated_at=now();
    -- 通常の同期と同じく、今作の記録はバージョン別の表にも持つ。
    insert into public.user_version_scores(user_id,song_id,chart,game_version_id,version_score,
      current_clear_status,current_medal_code,current_medal_manual)
    select u.user_id,u.song_id,u.chart,v_high,u.version_score,u.current_clear_status,u.current_medal_code,u.current_medal_manual
    from public.user_scores u
    where v_high is not null and u.song_id=p_song_id
      and exists(select 1 from public.pending_sync_scores p where p.id=any(v_ids) and p.user_id=u.user_id and p.chart=u.chart)
      and not (u.version_score=0 and u.current_clear_status='unplayed' and u.current_medal_code='none')
    on conflict(user_id,song_id,chart,game_version_id) do update set version_score=excluded.version_score,
      current_clear_status=excluded.current_clear_status,current_medal_code=excluded.current_medal_code,
      current_medal_manual=excluded.current_medal_manual,updated_at=now();
    delete from public.pending_sync_scores where id=any(v_ids);
  end if;

  if v_vids is not null then
    insert into public.user_scores as t(user_id,song_id,chart,score,official_score,manual_history_score,version_score,
      current_clear_status,medal_code,rank_code,source)
    select distinct on (p.user_id,p.chart) p.user_id,p_song_id,p.chart,greatest(p.score,p.version_score),p.score,0,0,'failed',
      p.medal_code,p.rank_code,'sync'
    from public.pending_version_scores p where p.id=any(v_vids)
    order by p.user_id,p.chart,p.score desc,p.updated_at desc,p.id
    on conflict(user_id,song_id,chart) do update set
      official_score=greatest(t.official_score,excluded.official_score),
      score=greatest(t.official_score,excluded.official_score,t.manual_history_score,t.version_score),
      medal_code=case when excluded.medal_code='none' then t.medal_code else excluded.medal_code end,
      rank_code=case when excluded.rank_code='none' then t.rank_code else excluded.rank_code end,updated_at=now();
    insert into public.user_version_scores as t(user_id,song_id,chart,game_version_id,version_score,current_clear_status,current_medal_code)
    select distinct on (p.user_id,p.chart,p.game_version_id) p.user_id,p_song_id,p.chart,p.game_version_id,p.version_score,
      p.current_clear_status,p.current_medal_code
    from public.pending_version_scores p where p.id=any(v_vids)
      and not (p.version_score=0 and p.current_clear_status='unplayed' and p.current_medal_code='none')
    order by p.user_id,p.chart,p.game_version_id,p.updated_at desc,p.id
    on conflict(user_id,song_id,chart,game_version_id) do update set
      version_score=excluded.version_score,current_clear_status=excluded.current_clear_status,
      current_medal_code=excluded.current_medal_code,current_medal_manual=false,updated_at=now()
    where t.version_score<=excluded.version_score and not (t.current_medal_manual and
      (public.psm_medal_category(t.current_medal_code)=excluded.current_clear_status
        or (excluded.current_clear_status='failed' and t.current_medal_code in ('easy','long_off')))
      and t.version_score=excluded.version_score);
    delete from public.pending_version_scores where id=any(v_vids);
  end if;

  delete from public.song_requests r
  where r.status='pending' and public.pcm_chart_level(v_song,r.chart) is not null
    and r.level in (0,public.pcm_chart_level(v_song,r.chart))
    and (r.song_id=p_song_id
      or (public.normalize_popn_text(r.title)=public.normalize_popn_text(v_song.title)
        and public.normalize_popn_text(r.artist)=public.normalize_popn_text(v_song.artist)
        and public.normalize_popn_text(r.genre)=public.normalize_popn_text(v_song.genre)));
  update public.sync_song_correction_requests c set status='approved',target_song_id=p_song_id,reviewed_at=now()
  where c.status='pending'
    and public.normalize_popn_text(c.official_title)=public.normalize_popn_text(v_song.title)
    and public.normalize_popn_text(c.official_artist)=public.normalize_popn_text(v_song.artist)
    and public.normalize_popn_text(c.official_genre)=public.normalize_popn_text(v_song.genre);
  return coalesce(cardinality(v_ids),0)+coalesce(cardinality(v_vids),0);
end $f$;

CREATE OR REPLACE FUNCTION public.pcm_songs_release_pending() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
begin
  perform public.pcm_release_pending(new.id);
  return null;
end $f$;
DROP TRIGGER IF EXISTS pcm_songs_release_pending_insert ON public.songs;
CREATE TRIGGER pcm_songs_release_pending_insert AFTER INSERT ON public.songs
  FOR EACH ROW EXECUTE FUNCTION public.pcm_songs_release_pending();
DROP TRIGGER IF EXISTS pcm_songs_release_pending_update ON public.songs;
CREATE TRIGGER pcm_songs_release_pending_update AFTER UPDATE ON public.songs
  FOR EACH ROW WHEN ((old.master_key,old.genre,old.title,old.artist,old.light_level,old.normal_level,old.hyper_level,old.ex_level)
    IS DISTINCT FROM (new.master_key,new.genre,new.title,new.artist,new.light_level,new.normal_level,new.hyper_level,new.ex_level))
  EXECUTE FUNCTION public.pcm_songs_release_pending();

-- 未対応の依頼を「同じ曲・同じパート・同じ難易度」でまとめたもの。一覧・件数・承認・却下で共用する。
-- 難易度が不明な依頼は、難易度が分かっている同じ譜面の依頼があればそこに含める。
-- 曲情報の修正依頼が未対応の曲は、そちらを先に判断するため hidden にする。
CREATE OR REPLACE FUNCTION public.pcm_song_request_groups()
RETURNS TABLE(ids uuid[],song_id uuid,genre text,title text,artist text,chart text,level smallint,hidden boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  with r as (
    select q.*,public.normalize_popn_text(q.genre)||chr(31)||public.normalize_popn_text(q.title)||chr(31)||public.normalize_popn_text(q.artist) ident,
      coalesce(q.song_id,(select min(s.id::text)::uuid from public.songs s
        where public.normalize_popn_text(s.title)=public.normalize_popn_text(q.title)
          and public.normalize_popn_text(s.artist)=public.normalize_popn_text(q.artist)
          and public.normalize_popn_text(s.genre)=public.normalize_popn_text(q.genre) having count(*)=1)) target
    from public.song_requests q where q.status='pending'
  ), k as (
    select r.*,coalesce(r.target::text,r.ident) grp from r
  ), l as (
    select k.*,case when k.level=0 then coalesce(max(k.level) over (partition by k.grp,k.chart),0) else k.level end::smallint lv from k
  )
  select array_agg(l.id order by l.created_at),(array_agg(l.target))[1],(array_agg(l.genre order by l.created_at))[1],
    (array_agg(l.title order by l.created_at))[1],(array_agg(l.artist order by l.created_at))[1],l.chart,l.lv,
    (array_agg(l.target))[1] is null and exists(select 1 from public.sync_song_correction_requests c where c.status='pending'
      and public.normalize_popn_text(c.official_genre)||chr(31)||public.normalize_popn_text(c.official_title)||chr(31)||public.normalize_popn_text(c.official_artist)=min(l.ident))
  from l group by l.grp,l.chart,l.lv
$f$;

CREATE OR REPLACE FUNCTION public.admin_list_song_requests_v2(p_search text DEFAULT ''::text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
declare v_result jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select coalesce(jsonb_agg(to_jsonb(z) order by z.created_at desc),'[]'::jsonb) into v_result from (
    select g.ids[1] id,g.genre,g.title,g.artist,g.chart,g.level,g.song_id,
      public.pcm_chart_level(s,g.chart) current_level,
      case when g.song_id is null then 'song' when public.pcm_chart_level(s,g.chart) is null then 'chart' else 'level' end kind,
      d.users,d.usernames,d.notes,d.created_at
    from public.pcm_song_request_groups() g
    left join public.songs s on s.id=g.song_id
    cross join lateral (
      select count(distinct r.user_id) users,array_agg(distinct coalesce(p.username,'不明')) usernames,
        coalesce(array_agg(distinct r.note) filter(where btrim(r.note)<>'' and r.note not like '公式サイト同期%'),'{}') notes,
        min(r.created_at) created_at
      from public.song_requests r left join public.profiles p on p.id=r.user_id where r.id=any(g.ids)
    ) d
    where not g.hidden and (coalesce(p_search,'')=''
      or concat_ws(' ',g.genre,g.title,g.artist,array_to_string(d.usernames,' ')) ilike '%'||p_search||'%')
    order by d.created_at desc limit 500
  ) z;
  return v_result;
end $f$;

-- 承認。同じ内容の依頼をまとめて処理する。難易度が不明な依頼だけ p_level を使う。登録した譜面数を返す。
CREATE OR REPLACE FUNCTION public.approve_song_request_v3(p_request_id uuid,p_level integer DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
declare g record; v_level smallint; v_song uuid; v_source text; v_before bigint; v_after bigint;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  perform 1 from public.song_requests where status='pending' order by id for update;
  select * into g from public.pcm_song_request_groups() x where p_request_id=any(x.ids);
  if not found then raise exception '未対応の依頼が見つかりません。'; end if;
  v_level:=case when g.level>0 then g.level else p_level end;
  if v_level is null or v_level not between 1 and 50 then raise exception '難易度を1～50で入力してください。'; end if;
  select (select count(*) from public.pending_sync_scores)+(select count(*) from public.pending_version_scores) into v_before;
  v_song:=g.song_id;
  -- 難易度が不明のまま届いた依頼も、承認した難易度で登録する（マスター更新時に保留スコアが登録される）。
  if v_song is null then
    v_source:=lower(concat_ws('|',btrim(g.genre),btrim(g.title),btrim(g.artist)));
    insert into public.songs as s(master_key,genre,title,artist,banner_url,light_level,normal_level,hyper_level,ex_level)
    values(md5(v_source)||md5('popn-score-manager|'||v_source),btrim(g.genre),btrim(g.title),btrim(g.artist),'',
      case when g.chart='LIGHT' then v_level end,case when g.chart='NORMAL' then v_level end,
      case when g.chart='HYPER' then v_level end,case when g.chart='EX' then v_level end)
    returning id into v_song;
  else
    update public.songs set
      light_level=case when g.chart='LIGHT' then v_level else light_level end,
      normal_level=case when g.chart='NORMAL' then v_level else normal_level end,
      hyper_level=case when g.chart='HYPER' then v_level else hyper_level end,
      ex_level=case when g.chart='EX' then v_level else ex_level end,updated_at=now()
    where id=v_song;
  end if;
  perform public.pcm_release_pending(v_song);
  delete from public.song_requests where id=any(g.ids) and status='pending';
  select (select count(*) from public.pending_sync_scores)+(select count(*) from public.pending_version_scores) into v_after;
  return (v_before-v_after)::integer;
end $f$;

-- 更新前の画面が開いたままでも同じ処理になるようにする。
CREATE OR REPLACE FUNCTION public.approve_song_request_v2(p_request_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
begin
  perform public.approve_song_request_v3(p_request_id,null); -- pcm_: まとめて承認
  return true;
end $f$;

CREATE OR REPLACE FUNCTION public.reject_song_request_v2(p_request_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
declare v_ids uuid[]; v_count integer;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select x.ids into v_ids from public.pcm_song_request_groups() x where p_request_id=any(x.ids);
  if v_ids is null then raise exception '未対応の依頼が見つかりません。'; end if;
  update public.song_requests set status='rejected' where id=any(v_ids) and status='pending';
  get diagnostics v_count=row_count;
  return v_count;
end $f$;

-- 本人の承認待ちスコア。同期の結果画面に出す。
CREATE OR REPLACE FUNCTION public.my_pending_sync_scores()
RETURNS TABLE(title text,genre text,artist text,chart text,level smallint,current_level smallint,score integer,version_score integer,reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  select p.title,p.genre,p.artist,p.chart,p.level,public.pcm_chart_level(s,p.chart),p.score,p.version_score,
    case when s.id is null and exists(select 1 from public.songs o where public.normalize_popn_text(o.title)=public.normalize_popn_text(p.title)) then 'info'
      when s.id is null then 'song' when public.pcm_chart_level(s,p.chart) is null then 'chart' else 'level' end
  from (select user_id,master_key,genre,title,artist,chart,level,score,version_score from public.pending_sync_scores
        union all select user_id,master_key,genre,title,artist,chart,level,score,version_score from public.pending_version_scores) p
  left join public.songs s on s.id=public.pcm_resolve_song(p.master_key,p.genre,p.title,p.artist)
  where p.user_id=(select auth.uid()) order by p.title,p.chart
$f$;

CREATE OR REPLACE FUNCTION public.admin_notice_counts_v32()
RETURNS TABLE(requests bigint,banners bigint,feedback bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT
    (SELECT count(*) FROM public.pcm_song_request_groups() g WHERE NOT g.hidden)::bigint,
    (SELECT count(*) FROM public.banner_requests b WHERE lower(coalesce(b.status,'pending'))='pending' AND nullif(btrim(coalesce(b.image_path,'')),'') IS NOT NULL)::bigint,
    (SELECT count(*) FROM public.feedback_reports f WHERE lower(coalesce(f.status,'pending'))='pending' AND nullif(btrim(coalesce(f.message,'')),'') IS NOT NULL)::bigint
  WHERE EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid());
$f$;

-- 既存の2関数は、必要な所だけを書き換える。
DO $patch$
DECLARE d text; n text;
BEGIN
  d:=replace(pg_get_functiondef('public.sync_my_scores_v320(jsonb,uuid,text)'::regprocedure),chr(13)||chr(10),chr(10));
  IF d NOT LIKE '%pcm_hold_sync_records%' THEN
    n:=replace(d,E' select x.saved,x.unmatched into v_saved,v_unmatched\n',
      E' -- 曲・パートがない、難易度が違う譜面は先に保留へ回し、残りだけを登録する。\n'
      ||E' select (slug=''master_cdbb557d24080162a681ae5c'') into v_high\n from public.game_versions where id=p_game_version_id;\n'
      ||E' v_held:=jsonb_array_length(p_records);\n'
      ||E' p_records:=public.pcm_hold_sync_records(p_records,p_game_version_id,coalesce(v_high,false));\n'
      ||E' v_held:=v_held-jsonb_array_length(p_records);\n'
      ||E' select x.saved,x.unmatched into v_saved,v_unmatched\n');
    n:=replace(n,E' v_count integer;\nbegin',E' v_count integer;\n v_held integer;\nbegin');
    n:=replace(n,'coalesce(v_unmatched,0);','coalesce(v_unmatched,0)+v_held;');
    IF n NOT LIKE '%v_held integer;%' OR n NOT LIKE '%pcm_hold_sync_records%' OR n NOT LIKE '%+v_held;%' THEN
      RAISE EXCEPTION 'PCM: sync_my_scores_v320 patch failed'; END IF;
    EXECUTE n;
  END IF;

  -- 管理者が「別の曲」と判断した曲は、追加依頼が残っている間は修正依頼に戻さない。
  d:=replace(pg_get_functiondef('public.report_sync_review_item(text,text,text,text)'::regprocedure),chr(13)||chr(10),chr(10));
  IF d NOT LIKE '%pcm_%' THEN
    n:=replace(d,E'   IF v_old.status=''pending'' THEN RETURN false; END IF;\n',
      E'   IF v_old.status=''pending'' THEN RETURN false; END IF;\n'
      ||E'   -- pcm_: 別の曲として追加依頼で扱っている間は、修正依頼に戻さない。\n'
      ||E'   IF v_old.status=''rejected'' AND EXISTS(SELECT 1 FROM public.song_requests r WHERE r.status=''pending''\n'
      ||E'     AND public.normalize_popn_text(r.title)=public.normalize_popn_text(p_title)\n'
      ||E'     AND public.normalize_popn_text(r.artist)=public.normalize_popn_text(p_artist)\n'
      ||E'     AND public.normalize_popn_text(r.genre)=public.normalize_popn_text(p_genre)) THEN RETURN false; END IF;\n');
    IF n NOT LIKE '%pcm_%' THEN RAISE EXCEPTION 'PCM: report_sync_review_item patch failed'; END IF;
    EXECUTE n;
  END IF;
END $patch$;

-- 内部用の関数はサイトから直接呼べないようにする。
REVOKE ALL ON FUNCTION public.pcm_chart_level(public.songs,text),public.pcm_resolve_song(text,text,text,text),
  public.pcm_hold_sync_records(jsonb,uuid,boolean),public.pcm_release_pending(uuid),public.pcm_songs_release_pending(),
  public.pcm_song_request_groups() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.admin_list_song_requests_v2(text),public.approve_song_request_v3(uuid,integer),
  public.reject_song_request_v2(uuid),public.my_pending_sync_scores() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_list_song_requests_v2(text),public.approve_song_request_v3(uuid,integer),
  public.reject_song_request_v2(uuid),public.my_pending_sync_scores() TO authenticated,service_role;

-- 曲は登録済みなのに保留のまま残っているスコアを、ここで登録する。
SELECT public.pcm_release_pending(s) FROM (
  SELECT DISTINCT public.pcm_resolve_song(master_key,genre,title,artist) s FROM public.pending_sync_scores) q WHERE s IS NOT NULL;
NOTIFY pgrst,'reload schema';
COMMIT;
