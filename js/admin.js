import{requireDb}from"./supabase.js";
import{loadWikiDifficultiesForSongs}from"./wiki-sync.js?v=3.2.43";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])),fmt=v=>v?new Date(v).toLocaleString("ja-JP"):"-",PAGE_SIZE=50,USER_PAGE_SIZE=30;const pageSize=()=>tab==="users"?USER_PAGE_SIZE:PAGE_SIZE;let tab="master",search="",page=1,masterLevel="ALL",masterVersion="ALL",masterChart="ALL",serverPaged=false,serverTotal=0,versionNameCache=null;
async function versionNames(db){if(versionNameCache)return versionNameCache;const{data,error}=await db.from("game_versions").select("id,name");if(error)throw error;versionNameCache=new Map((data||[]).map(v=>[v.id,v.name]));return versionNameCache;}
export async function isAdmin(){const{data,error}=await requireDb().rpc("is_admin");if(error)throw error;return!!data;}
async function rows(){const db=requireDb();serverPaged=false;serverTotal=0;if(tab==="master"){const fields="id,master_key,genre,title,artist,banner_url,light_level,normal_level,hyper_level,ex_level,version_id";let q=db.from("songs").select(fields,{count:"exact"}).order("title");if(search)q=q.or(`title.ilike.%${search}%,genre.ilike.%${search}%,artist.ilike.%${search}%`);if(masterVersion==="UNSET")q=q.is("version_id",null);else if(masterVersion!=="ALL")q=q.eq("version_id",masterVersion);if(masterChart!=="ALL"&&masterLevel==="ALL")q=q.not(`${masterChart.toLowerCase()}_level`,"is",null);if(masterLevel!=="ALL"){const level=Math.max(1,Math.min(50,Number(masterLevel)||0));if(masterChart==="ALL")q=q.or(`light_level.eq.${level},normal_level.eq.${level},hyper_level.eq.${level},ex_level.eq.${level}`);else q=q.eq(`${masterChart.toLowerCase()}_level`,level);}const from=(page-1)*PAGE_SIZE,{data,error,count}=await q.range(from,from+PAGE_SIZE-1);if(error)throw error;const names=await versionNames(db),list=data||[];for(const song of list)song.game_versions={name:names.get(song.version_id)||"未設定"};const wikiBySong=await loadWikiDifficultiesForSongs(list.map(song=>song.id));for(const song of list)song.wiki_difficulties=wikiBySong.get(song.id)||[];serverPaged=true;serverTotal=Number(count)||0;return list;}if(tab==="versions"){const{data,error}=await db.from("game_versions").select("*").order("sort_order");if(error)throw error;return data||[];}if(tab==="users"){const size=USER_PAGE_SIZE,offset=(page-1)*size,{data,error}=await db.rpc("admin_list_users_v3",{p_search:search,p_limit:size,p_offset:offset});if(error)throw error;const list=data||[];serverPaged=true;serverTotal=Number(list[0]?.total_count)||0;return list;}if(tab==="corrections"){const{data,error}=await db.rpc("admin_list_sync_corrections",{p_search:search});if(error)throw error;/* The standard work queue contains only actionable requests. Approved/rejected records remain in the database for audit. */return(data||[]).filter(x=>x.status==="pending");}if(tab==="feedback"){const{data,error}=await db.rpc("admin_list_feedback",{p_search:search});if(error)throw error;return(data||[]).filter(x=>String(x.message||"").trim()&&!String(x.message||"").startsWith("[自動報告・曲マスター照合不一致]"));}if(tab==="banners"){const{data,error}=await db.rpc("admin_list_banner_requests",{p_search:search});if(error)throw error;return(data||[]).filter(x=>typeof x.image_path==="string"&&x.image_path.trim());}const{data,error}=await db.rpc("admin_list_song_requests",{p_search:search});if(error)throw error;return data||[];}
const levels=x=>["LIGHT","NORMAL","HYPER","EX"].map(c=>`${c} ${x[c.toLowerCase()+"_level"]??"-"}`).join(" / ");
function pager(total){const size=pageSize(),pages=Math.max(1,Math.ceil(total/size));page=Math.min(page,pages);if(pages<=1)return"";const options=Array.from({length:pages},(_,i)=>`<option value="${i+1}" ${i+1===page?"selected":""}>${i+1} / ${pages}</option>`).join("");return `<nav class="score-pager"><span>${total.toLocaleString("ja-JP")}件</span><div class="pager-controls"><button type="button" data-admin-page="${page-1}" ${page===1?"disabled":""}>◀</button><label class="pager-select"><select data-admin-page-select>${options}</select></label><button type="button" data-admin-page="${page+1}" ${page===pages?"disabled":""}>▶</button></div></nav>`;}
function view(all){const size=pageSize(),total=serverPaged?serverTotal:all.length,list=serverPaged?all:all.slice((page-1)*size,page*size);let html;if(tab==="master")html=list.map(x=>`<article class="admin-card master-song-card"><div class="admin-card-main">${x.banner_url?`<img src="${esc(x.banner_url)}" alt="">`:`<span class="admin-no-image">NO IMAGE</span>`}<div class="master-song-copy"><strong>${esc(x.title)}</strong><small>${esc(x.genre)} / ${esc(x.artist)}</small><small>カテゴリ：${esc(x.game_versions?.name||"未設定")}</small><small class="master-song-levels">${levels(x)}</small>${x.wiki_difficulties?.length?`<small class="master-wiki-difficulty">Wiki難易度：${x.wiki_difficulties.map(w=>`${esc(w.chart)} ${esc(w.difficulty_text)}`).join(" / ")}</small>`:""}</div></div><button class="sub-button" data-edit-song="${encodeURIComponent(JSON.stringify(x))}">編集</button></article>`).join("");else if(tab==="versions")html=list.map(x=>`<article class="admin-card"><div><strong>${esc(x.name)}</strong><small>並び順 ${x.sort_order} / ${x.is_current?"現行":"過去"} / ${x.is_active?"有効":"無効"}</small>${x.sync_path?`<small>同期元：${esc(x.sync_path)}</small>`:""}</div><div class="admin-actions"><button class="sub-button" data-edit-version="${encodeURIComponent(JSON.stringify(x))}">編集</button><button class="danger-button" data-delete-version="${x.id}" data-version-name="${encodeURIComponent(x.name)}">削除</button></div></article>`).join("");else if(tab==="corrections")html=list.map(x=>`<article class="admin-card correction-card"><label class="correction-check"><input type="checkbox" data-correction-check="${esc(x.fingerprint)}" ${x.status!=="pending"?"disabled":""}></label><div class="correction-main"><strong>${esc(x.official_title)}</strong><small>公式：${esc(x.official_genre)} / ${esc(x.official_artist)}</small><small>状態：${x.status==="pending"?"未対応":x.status==="approved"?"承認済み":"却下済み"}</small>${(()=>{const candidates=Array.isArray(x.candidates)?x.candidates:[];if(candidates.length===1){const c=candidates[0];return `<div class="correction-target"><small>登録マスター（候補1件・自動選択）</small><div>${esc(c.genre)} / ${esc(c.title)} / ${esc(c.artist)}</div><input type="hidden" data-correction-song="${esc(x.fingerprint)}" value="${esc(c.id)}"></div>`;}if(!candidates.length){const hints=Array.isArray(x.title_candidates)?x.title_candidates:[];return `<div class="correction-target"><small>登録マスター</small><div>曲名・アーティスト完全一致候補なし（承認不可）</div>${hints.length?`<small>曲名一致の参考候補（アーティスト要確認）：${hints.map(c=>`${esc(c.genre)} / ${esc(c.title)} / ${esc(c.artist)}`).join(" ／ ")}</small>`:""}<input type="hidden" data-correction-song="${esc(x.fingerprint)}" value=""></div>`;}return `<label>登録マスター<select data-correction-song="${esc(x.fingerprint)}" ${x.status!=="pending"?"disabled":""}><option value="">選択してください</option>${candidates.map(c=>`<option value="${esc(c.id)}">${esc(c.genre)} / ${esc(c.title)} / ${esc(c.artist)}</option>`).join("")}</select></label><small>候補が複数あるため対象曲を選択してください。</small>`;})()}</div><div class="admin-actions"><button data-correction-decision="approved" data-correction-id="${esc(x.fingerprint)}" ${x.status!=="pending"||!(x.candidates||[]).length?"disabled":""}>承認</button><button data-correction-decision="rejected" data-correction-id="${esc(x.fingerprint)}" ${x.status!=="pending"?"disabled":""}>却下</button></div></article>`).join("");else if(tab==="users")html=list.map(x=>`<article class="admin-card"><div><strong>${esc(x.username)}</strong><small>登録 ${x.registered_count}譜面 / 平均 ${x.average_score||0}</small><small>登録日時：${fmt(x.created_at)}</small><small>最終編集日時：${fmt(x.last_updated_at)}</small></div><div class="admin-actions"><button class="sub-button" data-export-user="${x.user_id}" data-user-name="${encodeURIComponent(x.username)}">登録データCSV</button><button class="danger-button" data-delete-user="${x.user_id}" data-user-name="${encodeURIComponent(x.username)}">削除</button></div></article>`).join("");else if(tab==="banners")html=list.map(x=>{const path=typeof x.image_path==="string"?x.image_path.trim():"",preview=path?`<img data-banner-preview="${esc(x.id)}" alt="${esc(x.title)} のバナー候補">`:'<span class="admin-no-image">画像なし</span>',approve=path?`<button data-approve-banner="${x.id}" data-banner-path="${encodeURIComponent(path)}">承認</button>`:'<button disabled title="画像データが見つかりません">承認</button>';return`<article class="admin-card banner-admin-card"><div class="banner-request-admin-main">${preview}<div class="banner-request-admin-copy"><small class="request-kind">バナー登録依頼</small><strong>${esc(x.title)}</strong><small>${esc(x.genre)} / ${esc(x.artist)}</small><small>送信者：${esc(x.username||"不明")}</small><small>${fmt(x.created_at)}</small>${path?"":'<small class="error">画像データが見つかりません。</small>'}</div></div><div class="admin-actions">${approve}<button data-reject-banner="${x.id}">却下</button></div></article>`;}).join("");else if(tab==="requests")html=list.map(x=>{const valid=["LIGHT","NORMAL","HYPER","EX"].includes(x.chart)&&Number(x.level)>=1&&Number(x.level)<=50;return`<article class="admin-card request-card"><div class="request-card-content"><strong>${esc(x.title)}</strong><div class="request-chart"><span>${esc(x.chart||"未設定")}</span><span>${valid?`Lv.${x.level}`:"未設定"}</span></div><small class="request-meta">${esc(x.genre)} / ${esc(x.artist)}</small><small class="request-meta">送信者：${esc(x.username||"不明")}</small>${String(x.note||"").trim()?`<div class="request-note"><small>補足</small><p>${esc(x.note)}</p></div>`:""}<small class="request-meta">${fmt(x.created_at)}</small></div><div class="admin-actions"><button data-approve-request="${x.id}" ${valid?"":"disabled"}>承認</button><button data-status-table="song_requests" data-status-id="${x.id}" data-status="rejected">却下</button></div></article>`;}).join("");else html=list.map(x=>`<article class="admin-card feedback-admin-card"><div><div class="feedback-card-title"><strong>${x.category==="bug"?"不具合":"要望"}</strong><span class="status ${esc(x.status)}">${x.status==="resolved"?"解決済み":x.status==="answered"?"返信済み":"未対応"}</span></div><small class="feedback-sender">送信者：${esc(x.username||"不明")}</small><p>${esc(x.message)}</p>${x.device_name||x.browser_name?`<small>機種：${esc(x.device_name||"－")} / ブラウザ：${esc(x.browser_name||"－")}</small>`:""}${x.admin_reply?`<div class="admin-reply"><small>管理者返信</small>${esc(x.admin_reply)}</div>`:""}<small>${fmt(x.created_at)}</small></div><div class="admin-actions"><button data-reply-id="${x.id}">返信</button><button data-status-table="feedback_reports" data-status-id="${x.id}" data-status="resolved" ${x.status==="resolved"?"disabled":""}>解決済み</button><button class="danger-button" data-delete-feedback="${x.id}">削除</button></div></article>`).join("");return html+pager(total);}
export async function loadAdminNotices(){const db=requireDb(),{data,error}=await db.rpc("admin_notice_counts_v32");if(!error){const row=Array.isArray(data)?data[0]:data;if(row)return{requests:Number(row.requests)||0,banners:Number(row.banners)||0,feedback:Number(row.feedback)||0};}const safe=async promise=>{try{return await promise}catch{return null}},[requests,banners,feedback]=await Promise.all([safe(db.from("song_requests").select("id",{count:"exact",head:true}).eq("status","pending")),safe(db.rpc("admin_list_banner_requests",{p_search:""})),safe(db.rpc("admin_list_feedback",{p_search:""}))]);return{requests:Number(requests?.count)||0,banners:Array.isArray(banners?.data)?banners.data.filter(x=>String(x.image_path||"").trim()).length:0,feedback:Array.isArray(feedback?.data)?feedback.data.filter(x=>String(x.status||"pending").toLowerCase()==="pending"&&String(x.message||"").trim()).length:0};}
let adminRenderSequence=0;
async function loadBannerPreviews(list,sequence){
  const db=requireDb(),bucket=db.storage.from("banner-requests");
  await Promise.all(list.map(async item=>{
    const path=typeof item.image_path==="string"?item.image_path.trim():"";
    if(!path)return;
    const {data,error}=await bucket.createSignedUrl(path,300);
    if(sequence!==adminRenderSequence||tab!=="banners")return;
    const img=document.querySelector(`#adminContent img[data-banner-preview="${item.id}"]`);
    if(!img)return;
    if(error||!data?.signedUrl){img.replaceWith(Object.assign(document.createElement("span"),{className:"admin-no-image",textContent:"画像を表示できません"}));return;}
    img.src=data.signedUrl;
  }));
}

export async function renderAdmin(){const sequence=++adminRenderSequence,requestedTab=tab,el=document.querySelector("#adminContent");const bannerBulk=document.querySelector("#adminBannerBulk");if(bannerBulk)bannerBulk.hidden=requestedTab!=="master";const supabaseMigration=document.querySelector("#adminSupabaseBannerMigration");if(supabaseMigration)supabaseMigration.hidden=requestedTab!=="master";el.innerHTML='<div class="empty">読み込み中…</div>';try{const list=await rows();if(sequence!==adminRenderSequence||requestedTab!==tab)return;el.innerHTML=view(list)||'<div class="empty">データがありません。</div>';const controls=document.querySelector("#adminCorrectionControls");if(controls)controls.hidden=requestedTab!=="corrections";if(requestedTab==="banners")await loadBannerPreviews(list.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE),sequence);}catch(e){if(sequence!==adminRenderSequence||requestedTab!==tab)return;el.innerHTML=`<p class="error">${esc(e.message||e)}</p>`;}}
export function setAdminTab(v){tab=v;page=1;document.querySelectorAll("[data-admin-tab]").forEach(b=>b.classList.toggle("active",b.dataset.adminTab===v));document.querySelector("#adminAddButton").hidden=!["master","versions"].includes(v);const wikiButton=document.querySelector("#adminWikiSyncButton");if(wikiButton)wikiButton.hidden=v!=="master";document.querySelector("#adminMasterFilters").hidden=v!=="master";const bannerBulk=document.querySelector("#adminBannerBulk");if(bannerBulk)bannerBulk.hidden=v!=="master";const supabaseMigration=document.querySelector("#adminSupabaseBannerMigration");if(supabaseMigration)supabaseMigration.hidden=v!=="master";return renderAdmin();}export function setAdminSearch(v){search=v.trim();page=1;return renderAdmin();}export function setAdminMasterFilters({level,version,chart}){masterLevel=level;masterVersion=version;masterChart=chart;page=1;return renderAdmin();}function scrollAdminUsersTop(){if(tab!=="users")return;const target=document.querySelector("#adminContent");if(!target)return;const scroll=()=>{const top=Math.max(0,window.scrollY+target.getBoundingClientRect().top-12);window.scrollTo({top,behavior:"auto"});document.documentElement.scrollTop=top;document.body.scrollTop=top;};scroll();requestAnimationFrame(()=>requestAnimationFrame(scroll));}
export async function setAdminPage(v){page=Math.max(1,Number(v)||1);await renderAdmin();scrollAdminUsersTop();}export function currentAdminTab(){return tab;}
export async function updateStatus(table,id,status,adminReply){const data={status};if(adminReply!==undefined)data.admin_reply=adminReply;const{error}=await requireDb().from(table).update(data).eq("id",id);if(error)throw error;}
export async function deleteFeedback(id){const{error}=await requireDb().from("feedback_reports").delete().eq("id",id);if(error)throw error;}
export async function approveSongRequest(id){const{error}=await requireDb().rpc("approve_song_request_v2",{p_request_id:id});if(error)throw error;}
export async function approveBannerRequest(id,imagePath){
  const db=requireDb(),source=db.storage.from("banner-requests"),destination=db.storage.from("song-banners");
  const {data:file,error:downloadError}=await source.download(imagePath);
  if(downloadError)throw downloadError;
  if(!file)throw new Error("申請画像を取得できませんでした。");
  const extension={"image/png":"png","image/jpeg":"jpg","image/webp":"webp","image/gif":"gif"}[file.type];
  if(!extension||file.size>2*1024*1024)throw new Error("申請画像の形式またはサイズが不正です。");
  const targetPath=`songs/${crypto.randomUUID()}.${extension}`;
  const {error:uploadError}=await destination.upload(targetPath,file,{contentType:file.type,cacheControl:"31536000",upsert:false});
  if(uploadError)throw uploadError;
  const url=destination.getPublicUrl(targetPath).data.publicUrl;
  const {error}=await db.rpc("approve_banner_request",{p_request_id:id,p_banner_url:url});
  if(error)throw error;
}
export async function rejectBannerRequest(id){const{error}=await requireDb().from("banner_requests").update({status:"rejected"}).eq("id",id);if(error)throw error;}
export async function saveVersion(v,id){const data={name:v.name.trim(),slug:v.slug.trim(),sort_order:Number(v.sort_order),is_current:v.is_current,is_active:v.is_active,sync_path:v.sync_path||null},db=requireDb(),r=id?await db.from("game_versions").update(data).eq("id",id):await db.from("game_versions").insert(data);if(r.error)throw r.error;versionNameCache=null;}
export async function deleteVersion(id){const{error}=await requireDb().from("game_versions").delete().eq("id",id);if(error)throw error;versionNameCache=null;}

// GitHubバナー一括反映: 画像はGitHub Pagesで配信、DBは照合済みURLだけを変更する。
const bannerIdentity=value=>String(value??'').replace(/\u00a0/g,' ').replace(/[\t\r\n ]+/g,' ').trim().normalize('NFKC').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g,'').toLocaleLowerCase('ja-JP');
const bannerIdentityKey=row=>[row.genre,row.title,row.artist].map(bannerIdentity).join('\u001f');
const localBannerPath=/^\.\/assets\/song-banners\/[a-f0-9]{64}\.(?:png|jpg|webp|gif)$/i;
export async function importGithubBanners(file,{onProgress}={}){
  if(!await isAdmin())throw new Error('管理者アカウントのみ実行できます。');
  if(!file||file.size>5*1024*1024)throw new Error('5MB以下のbanner_manifest.jsonを選んでください。');
  let manifest;
  try{manifest=JSON.parse(await file.text());}catch{throw new Error('JSON形式が正しくありません。banner_manifest.jsonを指定してください。');}
  if(manifest?.format!=='psm-github-banners-v1'||!Array.isArray(manifest.songs))throw new Error('対応していない対応表です。抽出ZIP内のbanner_manifest.jsonを指定してください。');
  if(!manifest.songs.length||manifest.songs.length>20000)throw new Error('画像の対応表が空、または件数が多すぎます。');
  const db=requireDb(),songs=[];
  for(let offset=0;;offset+=1000){
    const {data,error}=await db.from('songs').select('id,genre,title,artist,banner_url').order('id').range(offset,offset+999);
    if(error)throw error;
    songs.push(...(data||[]));if(!data||data.length<1000)break;
  }
  const byIdentity=new Map();
  for(const row of songs){const key=bannerIdentityKey(row);if(!byIdentity.has(key))byIdentity.set(key,[]);byIdentity.get(key).push(row);}
  const matches=[],unmatched=[],ambiguous=[],invalid=[],unchanged=[];
  const counts=new Map();
  for(const row of manifest.songs){const key=bannerIdentityKey(row);counts.set(key,(counts.get(key)||0)+1);}
  for(const row of manifest.songs){
    const key=bannerIdentityKey(row),path=String(row?.banner_url||'');
    if(!localBannerPath.test(path)||!row.genre||!row.title||!row.artist){invalid.push(row);continue;}
    if(counts.get(key)!==1){ambiguous.push(row);continue;}
    const candidates=byIdentity.get(key)||[];
    if(candidates.length===0){unmatched.push(row);continue;}
    if(candidates.length!==1){ambiguous.push(row);continue;}
    if(candidates[0].banner_url===path){unchanged.push(row);continue;}
    matches.push({id:candidates[0].id,genre:row.genre,title:row.title,banner_url:path});
  }
  const summary=`対応表 ${manifest.songs.length}曲 / 更新対象 ${matches.length}曲 / 変更なし ${unchanged.length}曲 / 未照合 ${unmatched.length}曲 / 重複候補 ${ambiguous.length}曲 / 不正 ${invalid.length}曲`;
  if(!matches.length)return{updated:0,summary,unmatched,ambiguous,invalid};
  const uniquePaths=[...new Set(matches.map(row=>row.banner_url))];
  // Verify all matched banner paths against the public GitHub repository tree in
  // a single request. Checking ~2,000 assets individually with concurrent HEAD
  // requests triggers transient 503 responses from the GitHub Pages CDN.
  // A temporary CDN error does not mean the image is absent from the repository.
  const repositoryTreeUrl='https://api.github.com/repos/popntool/popn-score-manager/git/trees/main?recursive=1';
  let treeResponse;
  try{
    treeResponse=await fetch(repositoryTreeUrl,{headers:{Accept:'application/vnd.github+json'},cache:'no-store'});
  }catch(error){
    throw new Error(`GitHubの画像ファイル一覧を取得できませんでした。通信状態を確認して再試行してください（${error.message||error}）。DBは変更していません。`);
  }
  if(!treeResponse.ok){
    throw new Error(`GitHubの画像ファイル一覧を取得できませんでした（HTTP ${treeResponse.status}）。DBは変更していません。${treeResponse.status===403?' GitHub APIのアクセス制限の可能性があります。':''}`);
  }
  let tree;
  try{tree=await treeResponse.json();}catch{throw new Error('GitHubのファイル一覧を読み取れませんでした。DBは変更していません。');}
  if(!Array.isArray(tree?.tree)||tree.truncated===true){
    throw new Error('GitHubから完全な画像ファイル一覧を取得できませんでした。DBは変更していません。');
  }
  const publishedFiles=new Set(tree.tree.filter(entry=>entry.type==='blob'&&typeof entry.path==='string').map(entry=>entry.path));
  const missing=uniquePaths.filter(path=>!publishedFiles.has(path.slice(2)));
  onProgress?.(uniquePaths.length,uniquePaths.length,'verify');
  if(missing.length){
    throw new Error(`GitHubのmainブランチに存在しない画像が${missing.length}件あります。DBは変更していません。\n${missing.slice(0,3).join('\n')}`);
  }
  const firstFailures=[...unmatched.slice(0,5),...ambiguous.slice(0,5)].map(x=>`・${x.genre} / ${x.title}`).join('\n');
  if(!confirm(`GitHubに assets/song-banners/ の画像ファイルをアップロードし、公開済みですか？\n\n${summary}${firstFailures?`\n\n未照合・重複候補（抜粋）\n${firstFailures}`:''}\n\n曲マスターのバナーURLだけを一括更新します。続行しますか？`))return{updated:0,cancelled:true,summary};
  let updated=0;const errors=[];
  // 1曲ずつID指定で更新。既存の譜面・曲ID・ジャンル等は一切更新しない。
  const limit=5;let cursor=0;
  await Promise.all(Array.from({length:Math.min(limit,matches.length)},async()=>{
    while(cursor<matches.length){
      const item=matches[cursor++];
      const {error}=await db.from('songs').update({banner_url:item.banner_url}).eq('id',item.id);
      if(error)errors.push(`${item.title}: ${error.message}`);else updated++;
      onProgress?.(updated+errors.length,matches.length,'update');
    }
  }));
  return{updated,summary,unmatched,ambiguous,invalid,errors};
}

export async function saveSong(v,id){const n=x=>x?Number(x):null,text=x=>String(x??"").replaceAll("　"," ").trim(),data={master_key:text(v.master_key),genre:text(v.genre),title:text(v.title),artist:text(v.artist),banner_url:text(v.banner_url),light_level:n(v.light_level),normal_level:n(v.normal_level),hyper_level:n(v.hyper_level),ex_level:n(v.ex_level),version_id:v.version_id||null},db=requireDb(),r=id?await db.from("songs").update(data).eq("id",id):await db.from("songs").insert(data);if(r.error)throw r.error;}
export async function uploadSongBanner(file){if(!file?.size)return"";if(!["image/png","image/jpeg","image/webp","image/gif"].includes(file.type))throw new Error("PNG・JPEG・WebP・GIF画像を選択してください。");if(file.size>2*1024*1024)throw new Error("バナー画像は2MB以下にしてください。");const ext={"image/png":"png","image/jpeg":"jpg","image/webp":"webp","image/gif":"gif"}[file.type],path=`songs/${crypto.randomUUID()}.${ext}`,db=requireDb(),{error}=await db.storage.from("song-banners").upload(path,file,{cacheControl:"31536000",contentType:file.type,upsert:false});if(error)throw error;return db.storage.from("song-banners").getPublicUrl(path).data.publicUrl;}
export async function loadVersions(){const{data,error}=await requireDb().from("game_versions").select("id,name,slug,sort_order,is_current,sync_path").eq("is_active",true).order("sort_order");if(error)throw error;return data||[];}
export async function deleteUser(userId){const{error}=await requireDb().rpc("admin_delete_user",{p_user_id:userId});if(error)throw error;}
export async function clearMyRegisteredScores(){const db=requireDb(),{data:{user},error:userError}=await db.auth.getUser();if(userError)throw userError;if(!user)throw new Error("ログインが必要です。");const{error}=await db.from("user_scores").delete().eq("user_id",user.id);if(error)throw error;}

const ADMIN_MEDAL_LABELS={none:"未プレー",a:"PERFECT",perfect:"PERFECT",b:"FC・GOOD 1～5",fc_1_5:"FC・GOOD 1～5",c:"FC・GOOD 6～20",fc_6_20:"FC・GOOD 6～20",d:"FC・GOOD 21以上",fc_21_plus:"FC・GOOD 21以上",e:"クリア・BAD 1～5",clear_bad_1_5:"クリア・BAD 1～5",f:"クリア・BAD 6～20",clear_bad_6_20:"クリア・BAD 6～20",g:"クリア・BAD 21以上",clear_bad_21_plus:"クリア・BAD 21以上",h:"FAILED",i:"FAILED",j:"FAILED",failed_15_16:"FAILED",failed_12_14:"FAILED",failed_0_11:"FAILED",k:"EASY",easy:"EASY",l:"FAILED",m:"FAILED",n:"FAILED",long_off:"LONG・OFF"};
export async function exportUserScoresCsv(userId,username="user"){
 const db=requireDb(),all=[];
 for(let from=0;;from+=1000){
  const{data,error}=await db.from("user_scores").select("chart,version_score,current_clear_status,songs!inner(title,version_id,light_level,normal_level,hyper_level,ex_level)").eq("user_id",userId).order("updated_at",{ascending:false}).range(from,from+999);
  if(error)throw error;all.push(...(data||[]));if(!data||data.length<1000)break;
 }
 const {data:versions,error:versionsError}=await db.from("game_versions").select("id,name");if(versionsError)throw versionsError;const versionNames=new Map((versions||[]).map(v=>[v.id,v.name]));
 const csvCell=v=>`"${String(v??"").replaceAll('"','""')}"`,statusLabel={unplayed:"未プレー",failed:"未クリア",easy:"イージー",long_off:"ロングオフ",clear:"クリア",full_combo:"フルコンボ",perfect:"パーフェクト"},header=["バージョン","曲名","レベル","今作クリア状況","今作スコア"],lines=[header.map(csvCell).join(",")];
 for(const row of all){const chart=String(row.chart||"").toLowerCase(),level=row.songs?.[`${chart}_level`]??"",status=statusLabel[String(row.current_clear_status||"failed").toLowerCase()]||"未クリア";lines.push([versionNames.get(row.songs?.version_id)||"未設定",row.songs?.title||"",level,status,Number(row.version_score)||0].map(csvCell).join(","));}
 const blob=new Blob(["\uFEFF"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a"),safe=String(username||"user").replace(/[\\/:*?"<>|]/g,"_");a.href=url;a.download=`${safe}_登録データ.csv`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return all.length;
}

export async function decideSyncCorrection(fingerprint,decision,songId){const{error}=await requireDb().rpc("admin_decide_sync_correction",{p_fingerprint:fingerprint,p_decision:decision,p_song_id:songId||null});if(error)throw error;}

export async function loadCorrectionNoticeCounts(){const{data,error}=await requireDb().rpc("admin_sync_correction_counts");if(error)throw error;return{pending:Number(data?.pending)||0,legacy_feedback:Number(data?.legacy_feedback)||0};}
