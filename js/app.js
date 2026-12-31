import{isConfigured,requireDb}from"./supabase.js";
import{levelScoreAverages}from"./average-scores.js?v=20261231003";
import{changePassword,changeUsername,currentUser,discardRejectedSession,loadMyProfile,login,logout,onAuthChange,register,saveDisplayPreferences,saveOfficialPopnClass,savePoptomo}from"./auth.js?v=20261231003";
import{downloadSongMaster,importSongMaster}from"./songs.js?v=20261231003";
import{currentMedalCode,currentMedalForNewSong,rankFromScore,saveScore,songPopClass,syncScores,diagnoseSyncMatches,diagnoseTitleOnlyMatches}from"./scores.js?v=20261231003";
import{loadCatalogRevision,loadScoreCatalogCached as loadScoreCatalog}from"./catalog-cache.js?v=20261231003";
import{loadUsers,invalidateUserCache}from"./users.js?v=20261231003";
import{saveMyPsrSummary}from"./psr-summary.js?v=20261231003";
import{loadRivals,toggleRival,saveVisibility,rivalSongScores}from"./rivals.js?v=20261231003";
import{filterScores,MEDALS,medalInfo,medalInfo as rivalMedalInfo,renderPopClass,renderScores,renderStats,renderUsers,setTheme,showTab}from"./ui.js?v=20261231003";
import{loadBannerRequestSongs,loadFeedbackHistory,submitBannerRequest,submitFeedback,submitSongRequest}from"./requests.js?v=20261231003";
import{approveBannerRequest,approveSongRequest,clearMyRegisteredScores,currentAdminTab,decideSyncCorrection,deleteFeedback,deleteUser,deleteVersion,exportUserScoresCsv,isAdmin,loadAdminNotices,loadCorrectionNoticeCounts,loadVersions,rejectBannerRequest,renderAdmin,saveSong,saveVersion,setAdminMasterFilters,setAdminPage,setAdminSearch,setAdminTab,updateStatus,uploadSongBanner}from"./admin.js?v=20261231003";
import{loadWikiDifficulty,syncWikiDifficultyRange}from"./wiki-sync.js?v=20261231003";
import{shareLevelMedalImage,shareMedalDistributionImage,sharePopClassImage}from"./share.js?v=20261231003";
import{listPsrSnapshots,savePsrSnapshot,deletePsrSnapshot,comparePsrSnapshot}from"./psr-history.js?v=20261231003";
import{listUpdateHistory,getUpdateHistory,saveUpdateHistory,deleteUpdateHistory,currentChanges,renderUpdateHistoryImage,downloadHistoryImage,shareHistoryImage,HISTORY_IMAGE_PAGE_SIZE}from"./update-history.js?v=20261231003";

let scores=[],scorePage=1,userRows=[],userPage=1,userRequest=0,rivals=[],myUserId=null,authMode="login",selectedSong=null,editingScoreId=null,admin=false,adminEdit=null,preferenceUserId=null,officialPopnClass=null,gameVersions=[],selectedGameVersion=null,scoreLoadKey="",scoreDataDirty=true,adminCheckedUserId=null,rivalsLoadedUserId=null,refreshAuthPromise=null; 
const $=selector=>document.querySelector(selector);
const attr=value=>String(value??"").replace(/[&<>"]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[char]));
function resizeManualTitle(){const el=$("#songTitleInput");if(!el)return;el.style.height="auto";el.style.height=`${Math.max(38,el.scrollHeight)}px`;}
const wait=(fn,delay=250)=>{let timer;return(...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),delay);};};
function setHistoryInput(row){const input=$("#manualHistoryScore"),stored=Math.max(Number(row?.official_score)||0,Number(row?.manual_history_score)||0),display=Math.max(stored,Number(row?.version_score)||0);input.value=display||"";input.dataset.stored=String(stored);input.dataset.display=String(display);}
function historyValueForSave(){const input=$("#manualHistoryScore"),entered=Math.max(0,Number(input.value)||0),stored=Math.max(0,Number(input.dataset.stored)||0),display=Math.max(0,Number(input.dataset.display)||0);return display>stored&&entered===display?stored:entered;}

function populateVersionFilter(){const select=$("#versionFilter"),current=select.value,versions=[...new Map(scores.map(x=>[x.version_name,{name:x.version_name,order:x.version_order}])).values()].sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name,"ja"));select.innerHTML='<option value="ALL">全カテゴリ</option>'+versions.map(x=>`<option value="${attr(x.name)}">${attr(x.name)}</option>`).join("");select.value=[...select.options].some(x=>x.value===current)?current:"ALL";}
const HIGH_CHEERS_SLUG="master_cdbb557d24080162a681ae5c";
async function refreshGameVersions(force=false){
 if(gameVersions.length&&!force)return;
 const all=await loadVersions();
 gameVersions=all.filter(v=>Number(v.sort_order)>=29&&Number(v.sort_order)<100);
 const current=gameVersions.find(v=>v.is_current)||gameVersions.find(v=>v.slug===HIGH_CHEERS_SLUG);
 if(!current)throw new Error("スコア閲覧用のゲームバージョンがありません。");
 const saved=localStorage.getItem("popn-game-version");
 selectedGameVersion=gameVersions.find(v=>v.id===saved)||current;
 const select=$("#gameVersionSelect");
 select.innerHTML=gameVersions.map(v=>`<option value="${attr(v.id)}">${attr(v.name)}</option>`).join("");
 select.value=selectedGameVersion.id;
 const link=$("#syncDialog .official-link");
 if(link){link.hidden=!selectedGameVersion.sync_path;if(selectedGameVersion.sync_path)link.href=`https://p.eagate.573.jp${selectedGameVersion.sync_path}playdata/mu_top.html?page=0&version=-1&bemani=0&category=0&keyword=&sort=music&sort_type=up`;}
}
$("#gameVersionSelect").addEventListener("change",async event=>{
 const previous=selectedGameVersion,found=gameVersions.find(v=>v.id===event.target.value);
 if(!found)return;
 selectedGameVersion=found;localStorage.setItem("popn-game-version",found.id);
 try{await refreshAuth();if($(".tabs button.active")?.dataset.tab==="users")await refreshUsers(true);}catch(error){selectedGameVersion=previous;event.target.value=previous.id;localStorage.setItem("popn-game-version",previous.id);alert(error.message||error);}
});
function setScoreLoading(loading){const panel=$("#scoresPanel"),loader=$("#scoreLoading"),overview=$("#scoreOverview");panel?.classList.toggle("is-score-loading",loading);if(loader)loader.hidden=!loading;if(overview&&loading)overview.hidden=true;}
let sessionCheckedUserId=null;
async function performRefreshAuth(resetPage=true){
 window.psmLoading?.status("アカウントを確認しています",18);
 const user=await currentUser();
 myUserId=user?.id||null;
 // Requests that do not need each other's result start together. Attach handlers now:
 // a rejection must surface where the task is awaited, not as an unhandled rejection.
 const start=task=>{task.catch(()=>{});return task;};
 const versionsTask=start(isConfigured?refreshGameVersions():Promise.resolve());
 if(!user){
  await versionsTask;
  rivals=[];rivalsLoadedUserId=null;
  document.body.classList.remove("auth-pending","auth-guest","auth-user");document.body.classList.add("auth-guest");
  $("#logoutButton").hidden=true;
  invalidateUserCache();userRows=[];userRequest++;preferenceUserId=null;officialPopnClass=null;$("#playerName").textContent="";$("#officialPopnClass").textContent="－";admin=false;adminCheckedUserId=null;document.body.classList.remove("score-card-responsive");scores=[];scoreLoadKey="";scoreDataDirty=true;setScoreLoading(false);$("#scoreOverview").hidden=true;
  return;
 }
 const profileTask=start(loadMyProfile(user.id));
 const adminTask=adminCheckedUserId!==user.id?isAdmin().catch(()=>false):null;
 const rivalsTask=rivalsLoadedUserId!==user.id?loadRivals().catch(()=>[]):null;
 const revisionTask=isConfigured&&(scoreDataDirty||!scores.length)?start(loadCatalogRevision()):null;
 await versionsTask;
 if(rivalsTask){rivals=await rivalsTask;rivalsLoadedUserId=user.id;}
 document.body.classList.remove("auth-pending","auth-guest","auth-user");document.body.classList.add("auth-user");
 $("#logoutButton").hidden=false;
 const showLoading=!scores.length;
 try{
  if(showLoading)setScoreLoading(true);
  let profile;
  try{profile=await profileTask;}
  catch(error){if(await discardRejectedSession())return performRefreshAuth(resetPage);throw error;}
  $("#playerName").textContent=String(profile?.username||user.user_metadata?.username||"PLAYER");
  officialPopnClass=profile?.official_popn_class==null?null:Number(profile.official_popn_class);
  $("#officialPopnClass").textContent=Number.isFinite(officialPopnClass)?officialPopnClass.toFixed(2):"－";
  if(preferenceUserId!==user.id){
   setTheme(profile.theme);
   const level=profile.default_level==null?"ALL":String(profile.default_level);
   $("#defaultLevelFilter").value=level;$("#levelFilter").value=level;preferenceUserId=user.id;
  }
  if(adminTask){admin=await adminTask;adminCheckedUserId=user.id;}
  $("#adminTabButton").hidden=!admin;document.querySelectorAll(".admin-only").forEach(x=>x.hidden=!admin);document.querySelector(".tabs").classList.toggle("has-admin",admin);document.body.classList.add("score-card-responsive");
  const nextScoreKey=`${user.id}|${selectedGameVersion?.id||""}`;
  if(isConfigured&&(scoreDataDirty||scoreLoadKey!==nextScoreKey||!scores.length)){
   window.psmLoading?.status("曲データを読み込んでいます",58);
   scores=await loadScoreCatalog(user.id,selectedGameVersion,revisionTask);
   // Only the user list reads this summary, so the score list does not wait for it.
   saveMyPsrSummary(scores,selectedGameVersion).catch(error=>console.error(error)).finally(invalidateUserCache);
   scoreLoadKey=nextScoreKey;scoreDataDirty=false;
  }else if(!isConfigured){scores=[];scoreLoadKey="";}
  populateVersionFilter();
  if(admin)populateAdminMasterFilters().catch(error=>console.error(error));
  applyFilters(resetPage);$("#scoreOverview").hidden=false;
 }finally{if(showLoading)setScoreLoading(false);}
 // Confirm once per user, after the screen is ready, that the server still accepts the session.
 if(sessionCheckedUserId!==user.id){
  sessionCheckedUserId=user.id;
  discardRejectedSession().then(rejected=>{if(rejected)return refreshAuth();}).catch(error=>console.warn("Session check skipped",error));
 }
}
async function refreshAuth(resetPage=true){if(refreshAuthPromise)return refreshAuthPromise;refreshAuthPromise=performRefreshAuth(resetPage).finally(()=>{refreshAuthPromise=null;});return refreshAuthPromise;}
function updateAdminScoreCardPreviewScale(){}
function scheduleAdminScoreCardPreview(){}
function applyFilters(reset=false){if(reset)scorePage=1;const filtered=filterScores(scores);$("#scoreResultCount").textContent=`${filtered.length.toLocaleString("ja-JP")}件`;$("#scoreStartGuide").hidden=!scores.length||scores.some(storedSyncRow);scorePage=renderScores(filtered,scorePage);renderStats(filtered);renderPopClass(scores);scheduleAdminScoreCardPreview();updateScoreFilterSummary();}
function scoreFieldText(selector){return $(selector)?.selectedOptions?.[0]?.textContent?.trim()||"";}
function shortenScoreSummary(text,max=18){const value=String(text||"").trim();return value.length>max?`${value.slice(0,max)}…`:value;}
function getPreferredLevelFilterValue(){return $("#defaultLevelFilter")?.value||localStorage.getItem("popn-default-level")||"ALL";}
function countActiveScoreFilters(){return [$("#versionFilter")?.value!=="ALL"?$("#versionFilter").value:"",$("#medalFilter")?.value!=="ALL"?$("#medalFilter").value:"",$("#rankFilter")?.value!=="ALL"?$("#rankFilter").value:"",$("#currentMedalFilter")?.value!=="ALL"?$("#currentMedalFilter").value:"",$("#currentRankFilter")?.value!=="ALL"?$("#currentRankFilter").value:""] .filter(Boolean).length;}
function appendScoreChip(container,label,{muted=false,clear=""}={}){const chip=document.createElement(clear?"button":"span");chip.className=`score-active-chip${muted?" is-muted":""}${clear?" is-removable":""}`;chip.textContent=label;if(clear){chip.type="button";chip.dataset.clearFilter=clear;chip.setAttribute("aria-label",`${label} の条件を外す`);const mark=document.createElement("b");mark.textContent="×";mark.setAttribute("aria-hidden","true");chip.append(mark);}container.append(chip);}
// Each condition chip clears only itself; medal/rank inputs are driven by their own pickers.
function clearScoreFilter(name){const picker={medal:["#filterMedalPicker","medal"],rank:["#filterRankPicker","rank"],currentMedal:["#filterCurrentMedalPicker","medal"],currentRank:["#filterCurrentRankPicker","rank"]}[name];if(picker){$(`${picker[0]} [data-filter-${picker[1]}="ALL"]`)?.click();return;}if(name==="search")$("#searchInput").value="";else if(name==="level")$("#levelFilter").value="ALL";else if(name==="version")$("#versionFilter").value="ALL";applyFilters(true);}
function updateScoreFilterSummary(){const chips=$("#scoreActiveFilterChips"),countEl=$("#scoreFilterActiveCount");if(!chips||!countEl)return;chips.innerHTML="";const activeCount=countActiveScoreFilters();countEl.textContent=String(activeCount);countEl.hidden=!activeCount;const searchValue=$("#searchInput")?.value?.trim()||"";if(searchValue)appendScoreChip(chips,`検索：${shortenScoreSummary(searchValue,16)}`,{clear:"search"});const levelValue=$("#levelFilter")?.value||"ALL";if(levelValue!=="ALL")appendScoreChip(chips,`Lv.${levelValue}`,{clear:"level"});const versionValue=$("#versionFilter")?.value||"ALL";if(versionValue!=="ALL")appendScoreChip(chips,shortenScoreSummary(versionValue,18),{clear:"version"});const historyMedalValue=$("#medalFilter")?.value||"ALL",historyMedalLabel=$("#filterMedalButton")?.getAttribute("aria-label")?.split("：").pop()?.trim()||"全メダル";if(historyMedalValue!=="ALL")appendScoreChip(chips,`歴代メダル：${historyMedalLabel}`,{clear:"medal"});const historyRankValue=$("#rankFilter")?.value||"ALL";if(historyRankValue!=="ALL")appendScoreChip(chips,`歴代ランク：${historyRankValue==="UNPLAYED"?"NO PLAY":historyRankValue}`,{clear:"rank"});const currentMedalValue=$("#currentMedalFilter")?.value||"ALL",currentMedalLabel=$("#filterCurrentMedalButton")?.getAttribute("aria-label")?.split("：").pop()?.trim()||"全メダル";if(currentMedalValue!=="ALL")appendScoreChip(chips,`今作メダル：${currentMedalLabel}`,{clear:"currentMedal"});const currentRankValue=$("#currentRankFilter")?.value||"ALL";if(currentRankValue!=="ALL")appendScoreChip(chips,`今作ランク：${currentRankValue==="UNPLAYED"?"NO PLAY":currentRankValue}`,{clear:"currentRank"});appendScoreChip(chips,`並び替え：${scoreFieldText("#scoreSortField")} / ${scoreFieldText("#scoreSortOrder")}`,{muted:true});}
function setScoreDetailPanelState(which,open){const filterButton=$("#scoreFilterToggle"),sortButton=$("#scoreSortToggle"),filterPanel=$("#scoreFilterPanel"),sortPanel=$("#scoreSortPanel");if(which==="filter"){filterPanel.hidden=!open;filterButton.setAttribute("aria-expanded",String(open));filterButton.classList.toggle("is-open",open);if(open){sortPanel.hidden=true;sortButton.setAttribute("aria-expanded","false");sortButton.classList.remove("is-open");}}else{sortPanel.hidden=!open;sortButton.setAttribute("aria-expanded",String(open));sortButton.classList.toggle("is-open",open);if(open){filterPanel.hidden=true;filterButton.setAttribute("aria-expanded","false");filterButton.classList.remove("is-open");}}}
function closeScoreDetailPanels(){setScoreDetailPanelState("filter",false);setScoreDetailPanelState("sort",false);}
function toggleScoreDetailPanel(which){const panel=$(which==="filter"?"#scoreFilterPanel":"#scoreSortPanel");setScoreDetailPanelState(which,panel.hidden);}
function resetScoreFilters(){const preferredLevel=getPreferredLevelFilterValue();$("#searchInput").value="";$("#levelFilter").value=[...$("#levelFilter").options].some(option=>option.value===preferredLevel)?preferredLevel:"ALL";$("#versionFilter").value="ALL";$("#filterMedalPicker [data-filter-medal=\"ALL\"]")?.click();$("#filterCurrentMedalPicker [data-filter-medal=\"ALL\"]")?.click();$("#filterRankPicker [data-filter-rank=\"ALL\"]")?.click();$("#filterCurrentRankPicker [data-filter-rank=\"ALL\"]")?.click();}
function resetScoreSort(){const field=$("#scoreSortField");field.value="medal";$("#scoreSortOrder").value=DEFAULT_SCORE_SORT_ORDER[field.value]||"asc";}
async function toggleTheme(){const theme=document.documentElement.dataset.theme==="dark"?"light":"dark";setTheme(theme);try{await saveDisplayPreferences({theme});}catch(error){alert(`表示設定を保存できませんでした：${error.message||error}`);}}
function populateAverageLevelOptions(){
  for(const id of ["#averageLevelFrom","#averageLevelTo"]){
    const select=$(id);
    for(let level=50;level>=1;level--)select.add(new Option(String(level),String(level)));
  }
}
function populateLevels(){const selects=[$("#levelFilter"),$("#defaultLevelFilter"),$("#adminLevelFilter")];for(let level=50;level>=1;level--){for(const select of selects){const option=document.createElement("option");option.value=String(level);option.textContent=`Lv.${level}`;select.append(option);}}const saved=localStorage.getItem("popn-default-level")||"ALL";for(const select of selects.slice(0,2))select.value=[...select.options].some(x=>x.value===saved)?saved:"ALL";updateScoreFilterSummary();}
async function populateAdminMasterFilters(){const select=$("#adminVersionFilter"),current=select.value,versions=await loadVersions();select.innerHTML='<option value="ALL">全カテゴリ</option><option value="UNSET">未設定</option>'+versions.map(x=>`<option value="${attr(x.id)}">${attr(x.name)}</option>`).join("");select.value=[...select.options].some(x=>x.value===current)?current:"ALL";}
function syncNotice(){let box=document.querySelector("#syncSaveNotice");if(box)return box;const retry=document.querySelector("#psmLoadingRetry");if(retry){retry.hidden=true;retry.style.setProperty("display","none","important");}window.psmLoading?.status("同期したスコアを保存しています");box=document.createElement("div");box.id="syncSaveNotice";Object.assign(box.style,{position:"fixed",left:"12px",right:"12px",bottom:"12px",zIndex:"2147483647",maxWidth:"520px",margin:"0 auto",padding:"12px 14px",border:"2px solid var(--line,#334b93)",borderRadius:"12px",background:"var(--page,#fff)",color:"var(--text,#17244d)",boxShadow:"0 4px 18px #0004",fontSize:"14px"});box.innerHTML='<strong>スコアを保存中</strong><div data-sync-save-status>準備中…</div><progress data-sync-save-progress value="0" max="1" style="width:100%;margin-top:6px"></progress>';document.body.appendChild(box);return box;}
function storedSyncRow(row){return row&&!String(row.id||"").startsWith("catalog:")&&String(row.source||"")!=="catalog";}
function syncRowKey(row){return `${row.song_id||row.id}|${String(row.chart||"").toUpperCase()}`;}
function snapshotRegisteredSyncRows(rows){return new Map(rows.filter(storedSyncRow).map(row=>[syncRowKey(row),{song_id:row.song_id,master_key:row.master_key,chart:row.chart,title:row.title,genre:row.genre,artist:row.artist,banner_url:row.banner_url,level:row.level,score:Number(row.score)||0,version_score:Number(row.version_score)||0,medal_code:String(row.medal_code||"none"),current_clear_status:String(row.current_clear_status||"failed"),current_medal_code:String(currentMedalCode(row)||"none")} ]));}
function protectRegisteredSyncValues(records,registeredRows){const byMaster=new Map(),byIdentity=new Map();for(const row of registeredRows.filter(storedSyncRow)){const chart=String(row.chart||"").toUpperCase(),master=String(row.master_key||"");if(master)byMaster.set(`${master}|${chart}`,row);const identity=[row.genre,row.title,row.artist,chart].map(v=>String(v||"").normalize("NFKC").replace(/[\s\u00ad\u200b-\u200d\u2060\ufeff]+/g,"").toLocaleLowerCase("ja-JP")).join("|");if(identity!==`|||${chart.toLowerCase()}`)byIdentity.set(identity,row);}return records.map(record=>{const chart=String(record.chart||"").toUpperCase(),master=String(record.master_key||""),identity=[record.genre,record.title,record.artist,chart].map(v=>String(v||"").normalize("NFKC").replace(/[\s\u00ad\u200b-\u200d\u2060\ufeff]+/g,"").toLocaleLowerCase("ja-JP")).join("|"),old=byMaster.get(`${master}|${chart}`)||byIdentity.get(identity);if(!old)return record;const next={...record},incomingVersion=Number(record.version_score)||0,storedVersion=Number(old.version_score)||0;if(incomingVersion<storedVersion){next.version_score=storedVersion;next.current_clear_status=old.current_clear_status||"failed";}if(String(next.medal_code||"none").toLowerCase()==="none"&&String(old.medal_code||"none").toLowerCase()!=="none")next.medal_code=old.medal_code;return next;});}
function syncMedalView(code,score){if(Number(score)===100000)return{label:"COOL PERFECT",url:"./assets/cool-perfect.png"};const info=medalInfo(code);return{label:info.label||"－",url:info.url||""};}
function collectSyncUpdates(before,afterRows){const updates=[];for(const row of afterRows){const old=before.get(syncRowKey(row));if(!old)continue;const newVersionScore=Number(row.version_score)||0,newHistoryScore=Number(row.score)||0,newCurrentMedal=String(currentMedalCode(row)||"none"),newHistoryMedal=String(row.medal_code||"none");const currentScoreChanged=newVersionScore>old.version_score,historyScoreChanged=newHistoryScore>old.score,currentMedalChanged=old.current_medal_code!==newCurrentMedal&&newCurrentMedal!=="none",historyMedalChanged=old.medal_code!==newHistoryMedal&&newHistoryMedal!=="none";if(!currentScoreChanged&&!historyScoreChanged&&!currentMedalChanged&&!historyMedalChanged)continue;const sortScore=Math.max(currentScoreChanged?newVersionScore:0,historyScoreChanged?newHistoryScore:0,newVersionScore,newHistoryScore);updates.push({...row,currentScoreChanged,historyScoreChanged,currentMedalChanged,historyMedalChanged,oldVersionScore:old.version_score,newVersionScore,oldHistoryScore:old.score,newHistoryScore,oldCurrentMedal:old.current_medal_code,newCurrentMedal,oldHistoryMedal:old.medal_code,newHistoryMedal,sortScore});}return updates.sort((a,b)=>Number(b.sortScore||0)-Number(a.sortScore||0)||String(a.title||"").localeCompare(String(b.title||""),"ja"));}
function syncMedalHtml(code,score){const info=syncMedalView(code,score);return `<span class="sync-update-medal">${info.url?`<img src="${attr(info.url)}" alt="${attr(info.label)}" title="${attr(info.label)}">`:'<span class="sync-update-medal-empty">－</span>'}</span>`;}
function syncUpdateBlock(row,kind){const current=kind==="current",scoreChanged=current?row.currentScoreChanged:row.historyScoreChanged,medalChanged=current?row.currentMedalChanged:row.historyMedalChanged;if(!scoreChanged&&!medalChanged)return "";const scoreLabel=current?"今作スコア":"歴代スコア",medalLabel=current?"今作メダル":"歴代メダル",oldScore=current?row.oldVersionScore:row.oldHistoryScore,newScore=current?row.newVersionScore:row.newHistoryScore,oldMedal=current?row.oldCurrentMedal:row.oldHistoryMedal,newMedal=current?row.newCurrentMedal:row.newHistoryMedal;return `<div class="sync-update-change-block"><div class="sync-update-heading-grid"><div class="sync-update-heading-cell">${scoreChanged?`<span>${scoreLabel}</span>`:""}</div><div class="sync-update-heading-cell">${medalChanged?`<span>${medalLabel}</span>`:""}</div></div><div class="sync-update-value-grid"><div class="sync-update-value-cell sync-update-score-value">${scoreChanged?`<b>${Number(oldScore).toLocaleString("ja-JP")}</b><span>→</span><b class="is-new">${Number(newScore).toLocaleString("ja-JP")}</b>`:""}</div><div class="sync-update-value-cell sync-update-medal-value">${medalChanged?`${syncMedalHtml(oldMedal,oldScore)}<span class="sync-update-arrow">→</span>${syncMedalHtml(newMedal,newScore)}`:""}</div></div></div>`;}
function showSyncUpdates(updates){if(!updates.length)return false;const dialog=$("#syncUpdateDialog"),list=$("#syncUpdateList"),count=$("#syncUpdateCount");if(!dialog||!list||!count)return false;count.textContent=`${updates.length}件更新`;list.innerHTML=updates.map(row=>`<article class="sync-update-item"><div class="sync-update-top"><div class="sync-update-thumb">${row.banner_url?`<img class="sync-update-banner" src="${attr(row.banner_url)}" alt="${attr(row.title||"")}" loading="lazy">`:'<div class="sync-update-banner sync-update-no-banner">♪</div>'}</div><div class="sync-update-chart-level"><span class="sync-update-chart ${attr(String(row.chart||"").toLowerCase())}">${attr({LIGHT:"L",NORMAL:"N",HYPER:"H",EX:"EX"}[row.chart]||row.chart||"")}</span><span class="sync-update-level">${attr(row.level||"-")}</span></div><strong class="sync-update-song-title">${attr(row.title||"")}</strong></div><div class="sync-update-changes">${syncUpdateBlock(row,"current")}${syncUpdateBlock(row,"history")}</div></article>`).join("");dialog.hidden=false;dialog.showModal();return true;}
function showSyncFailures(result){const dialog=$("#syncFailureDialog"),summary=$("#syncFailureSummary"),list=$("#syncFailureList");if(!dialog||!summary||!list)return false;const details=Array.isArray(result?.failed_details)?result.failed_details:[];summary.textContent=`同期は一部完了しました。保存 ${Number(result?.saved)||0}譜面／保存できなかった譜面 ${Number(result?.failed)||0}譜面／曲マスター未登録 ${Number(result?.unmatched)||0}譜面です。保存できなかった譜面の記録は変更されていません。`;list.innerHTML=details.length?details.map((row,i)=>`<article class="sync-failure-item"><div class="sync-failure-title"><b>${i+1}. ${attr(row.title||"曲名不明")}</b><span>${attr(row.chart||"-")}</span></div>${row.genre?`<div class="sync-failure-meta"><small>ジャンル</small><span>${attr(row.genre)}</span></div>`:""}${row.artist?`<div class="sync-failure-meta"><small>アーティスト</small><span>${attr(row.artist)}</span></div>`:""}<div class="sync-failure-values"><span>歴代 ${Number(row.score||0).toLocaleString("ja-JP")}</span><span>今作 ${Number(row.version_score||0).toLocaleString("ja-JP")}</span></div><details><summary>エラー内容</summary><code>${attr(row.error||"保存処理でエラーが発生しました。")}</code></details></article>`).join(""):'<p class="empty">失敗した譜面の詳細を取得できませんでした。</p>';dialog.showModal();return true;}

// Classify metadata *before* any score RPC. Failure to classify aborts the sync (fail closed).
async function identifyHeldSyncSongs(records){
 const {data,error}=await requireDb().rpc("inspect_sync_review_records",{p_records:records});
 if(error)throw new Error(`曲情報の安全確認に失敗しました（保存はしていません）：${error.message}`);
 const rows=Array.isArray(data)?data:[];
 const keyOf=x=>[x.master_key,x.genre,x.title,x.artist].map(v=>String(v??"")).join("\u001f");
 const held=new Map(rows.map(row=>[keyOf(row),row]));
 const normal=[],excluded=[];
 for(const record of records){const issue=held.get(keyOf(record));if(issue)excluded.push({...record,reason:"曲情報の照合不一致（保存保留）",registered_genre:issue.registered_genre||"",registered_artist:issue.registered_artist||""});else normal.push(record);}
 if(rows.length&&!excluded.length)throw new Error("曲情報の保留対象を特定できませんでした。誤保存防止のため同期を中止しました。");
 return {normal,excluded,issues:[...new Map(rows.map(row=>[keyOf(row),row])).values()]};
}
async function notifySyncReviewIssues(issues){
 let failed=0;
 for(const issue of issues){
  try{
   const {error}=await requireDb().rpc("report_sync_review_item",{
    p_master_key:issue.master_key||"",p_genre:issue.genre||"",p_title:issue.title||"",p_artist:issue.artist||""
   });
   if(error)throw error;
  }catch(error){failed++;console.warn("曲情報の管理者通知に失敗",error);}
 }
 return failed;
}
async function importHash(){const marker="#popn-sync-gzip=";if(!location.hash.startsWith(marker))return;const notice=syncNotice(),status=notice.querySelector("[data-sync-save-status]"),progress=notice.querySelector("[data-sync-save-progress]");try{const binary=atob(decodeURIComponent(location.hash.slice(marker.length))),bytes=Uint8Array.from(binary,char=>char.charCodeAt(0)),text=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text(),payload=JSON.parse(text);if(payload.type!=="POPN_SCORE_SYNC"||!Array.isArray(payload.records))throw new Error("同期データが不正です。");
 const source=new URL(payload.source_url||"https://invalid.example/");
 const sourcePath=source.pathname;
 const syncVersion=gameVersions.find(v=>v.sync_path===sourcePath);
 if(source.origin!=="https://p.eagate.573.jp"||!/^\/game\/popn\/popn[0-9]+\/$/.test(sourcePath)||!syncVersion)
   throw new Error("同期元の公式サイトURLが未登録です。管理者にURLの登録を依頼してください。保存はしていません。");
 const syncBeforeRows=selectedGameVersion?.id===syncVersion.id?scores:await loadScoreCatalog(myUserId,syncVersion);
 const syncBefore=snapshotRegisteredSyncRows(syncBeforeRows);
 const previousOfficialForHistory=officialPopnClass;
 const safeRecords=protectRegisteredSyncValues(payload.records,syncBeforeRows);
 const syncedOfficialPopnClass=Number(payload.popn_class),hasOfficialPopnClass=payload.popn_class!==null&&payload.popn_class!==undefined&&Number.isFinite(syncedOfficialPopnClass)&&syncedOfficialPopnClass>=0;history.replaceState(null,"",location.pathname+location.search);progress.max=Math.max(1,payload.records.filter(x=>Number(x.score)>0||Number(x.version_score)>0||String(x.medal_code||"none").toLowerCase()!=="none"||String(x.rank_code||"none").toLowerCase()!=="none").length);status.textContent=`0/${progress.max}譜面を保存する準備中`;const diagnosis=await diagnoseSyncMatches(safeRecords);const diagnosticText=`同期照合（譜面数）\nキー一致 ${diagnosis.key_match}／3項目・曲名＋アーティスト一致 ${diagnosis.identity_match}／要確認 ${diagnosis.title_only_match}／未登録 ${diagnosis.unmatched}`;status.textContent=diagnosticText.replaceAll("\n","・");const heldSync=await identifyHeldSyncSongs(safeRecords);const reportFailures=await notifySyncReviewIssues(heldSync.issues);const result=await syncScores(heldSync.normal,info=>{progress.max=Math.max(1,info.total);progress.value=info.done;status.textContent=`${info.done}/${info.total}譜面を${syncVersion.name}へ保存中${info.retrying?"・通信状況に応じて自動再送しています":""}`;},syncVersion);// Merge safety holds into the existing saved/failed result shown to users.
result.failed+=heldSync.excluded.length;
result.failed_details.push(...heldSync.excluded.map(row=>({master_key:row.master_key,genre:row.genre,title:row.title,artist:row.artist,chart:row.chart,score:row.score,version_score:row.version_score,error:"曲情報の照合不一致。修正後に再同期してください。"})));
if(reportFailures){console.warn(`${reportFailures}件の修正依頼を管理者へ通知できませんでした`);result.failed_details.forEach(row=>{if(row.error==="曲情報の照合不一致。修正後に再同期してください。")row.error+=" 管理者への自動通知にも失敗しました。";});}
invalidateUserCache();if(hasOfficialPopnClass&&syncVersion.is_current)await saveOfficialPopnClass(syncedOfficialPopnClass);progress.value=progress.max;status.textContent=`${syncVersion.name}へ保存完了：${result.saved}譜面・曲マスター未登録 ${result.unmatched}譜面（条件を満たすデータを仮保存）${hasOfficialPopnClass?`・ポップンクラス ${syncedOfficialPopnClass.toFixed(2)}`:""}`;try{if(result.saved>0){selectedGameVersion=syncVersion;localStorage.setItem("popn-game-version",syncVersion.id);scoreDataDirty=true;}await refreshAuth();}catch(refreshError){console.error("Score reload after sync failed",refreshError);status.textContent+="・画面の更新に失敗しました（再読み込みしてください）";}if(result.saved>0&&selectedGameVersion?.id===syncVersion.id){try{await saveUpdateHistory({rows:scores,version:syncVersion,official:syncedOfficialPopnClass,source:'sync',fallbackBefore:syncBeforeRows,fallbackOfficial:previousOfficialForHistory});status.textContent+='・更新履歴を保存しました';}catch(historyError){console.error('Update history save failed',historyError);status.textContent+='・更新履歴を保存できませんでした';}}if(!result.failed&&result.saved&&selectedGameVersion?.id===syncVersion.id){try{await savePsrSnapshot(scores,syncedOfficialPopnClass,{automatic:true});status.textContent+="・PSR履歴を自動保存しました";}catch(snapshotError){console.error("PSR snapshot save failed",snapshotError);status.textContent+="・PSR履歴の保存に失敗しました";}}notice.querySelector("strong").textContent=result.failed?"スコアの一部を保存しました":"同期完了";if(result.failed){if(!showSyncFailures(result))alert(`同期は一部完了しました。保存 ${result.saved}譜面／保存できなかった譜面 ${result.failed}譜面／曲マスター未登録 ${result.unmatched}譜面（仮保存対象は承認後に反映）。曲情報の保留分は管理者による修正後、その他の失敗分は時間をおいて再同期してください。`);}else{const updates=collectSyncUpdates(syncBefore,scores);if(!showSyncUpdates(updates))alert(`同期完了：${syncVersion.name}へ${result.saved}譜面を保存しました。曲マスター未登録 ${result.unmatched}譜面（仮保存対象は承認後に反映）。${hasOfficialPopnClass?` ポップンクラス ${syncedOfficialPopnClass.toFixed(2)}。`:""}`);}notice.remove();}catch(error){status.textContent=`保存エラー：${error.message||error}`;notice.querySelector("strong").textContent="同期データの保存に失敗しました";alert(`同期に失敗しました：${error.message||error}`);}}

populateLevels();populateAverageLevelOptions();setTheme(localStorage.getItem("popn-theme")==="dark"?"dark":"light");$("#setupNotice").hidden=isConfigured;
let lockedScroll=0;function syncDialogLock(){const open=Boolean(document.querySelector("dialog[open]")),locked=document.body.classList.contains("modal-open");if(open&&!locked){lockedScroll=window.scrollY;document.body.classList.add("modal-open");document.body.style.top=`-${lockedScroll}px`;}else if(!open&&locked){document.body.classList.remove("modal-open");document.body.style.top="";window.scrollTo(0,lockedScroll);}}function bindDialog(dialog){
  dialog.addEventListener("close",()=>queueMicrotask(syncDialogLock));
  new MutationObserver(syncDialogLock).observe(dialog,{attributes:true,attributeFilter:["open"]});
  dialog.querySelectorAll("[data-dialog-close]").forEach(button=>button.addEventListener("click",()=>dialog.close()));
  dialog.querySelectorAll("[data-menu-back]").forEach(button=>button.addEventListener("click",()=>{const direct=dialog.dataset.openedFrom==="page";if(dialog.open)dialog.close();if(!direct)queueMicrotask(()=>$("#menuDialog").showModal());}));
}
document.querySelectorAll("dialog").forEach(bindDialog);
function showNotice(message){const dialog=$("#noticeDialog");$("#noticeMessage").textContent=String(message??"");if(dialog.open)dialog.close();dialog.showModal();}window.alert=showNotice;
function askConfirm(message){const dialog=$("#confirmDialog");$("#confirmMessage").textContent=String(message??"");return new Promise(resolve=>{dialog.addEventListener("close",()=>resolve(dialog.returnValue==="ok"),{once:true});dialog.showModal();});}
function askText(message){const dialog=$("#promptDialog"),input=$("#promptInput");$("#promptLabel").textContent=String(message??"");input.value="";return new Promise(resolve=>{dialog.addEventListener("close",()=>resolve(dialog.returnValue==="ok"?input.value:null),{once:true});dialog.showModal();queueMicrotask(()=>input.focus());});}

// Compute from the full, unfiltered catalog, not the visible song list or PSR selection.
function showLevelAverages(){
  const startInput=$("#averageLevelFrom"),endInput=$("#averageLevelTo"),output=$("#averageScoreResult");
  const start=Number(startInput.value),end=Number(endInput.value);
  if(!startInput.value||!endInput.value||!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>50||start>end){
    output.textContent="レベルは1～50の範囲で、開始レベルを終了レベル以下にして選択してください。";
    return;
  }
  const averages=levelScoreAverages(scores,start,end);
  output.innerHTML=`<table class="average-score-table"><thead><tr><th scope="col">レベル</th><th scope="col">歴代スコア</th><th scope="col">今作スコア</th></tr></thead><tbody>${averages.map(row=>`<tr><th scope="row">${row.level}</th><td>${row.historyCount?row.historyAverage.toFixed(2):"－"}</td><td>${row.currentCount?row.currentAverage.toFixed(2):"－"}</td></tr>`).join("")}</tbody></table>`;
}
$("#averageScoreButton").addEventListener("click",()=>{
  $("#menuDialog").close();
  $("#averageScoreResult").textContent="表示レベルを選択して「表示する」を押してください。";
  $("#averageScoreDialog").showModal();
});
$("#averageScoreShowButton").addEventListener("click",showLevelAverages);

$("#menuButton").addEventListener("click",()=>$("#menuDialog").showModal());$("#displaySettingsButton").addEventListener("click",()=>openMenuChild("#displaySettingsDialog"));$("#settingsThemeButton").addEventListener("click",toggleTheme);
$("#defaultLevelFilter").addEventListener("change",async event=>{const value=event.target.value;localStorage.setItem("popn-default-level",value);$("#levelFilter").value=value;applyFilters(true);try{await saveDisplayPreferences({defaultLevel:value});}catch(error){alert(`表示設定を保存できませんでした：${error.message||error}`);}});
async function refreshUsers(reset=false){
 if(reset)userPage=1;
 const request=++userRequest,version=selectedGameVersion?.id,search=$("#userSearchInput").value;
 const rows=await loadUsers(search,version);
 // An older search/version request must never overwrite a newer result or page.
 if(request!==userRequest||version!==selectedGameVersion?.id||search!==$("#userSearchInput").value)return;
 userRows=rows;
 userPage=renderUsers(userRows,userPage,new Set(rivals.map(x=>x.user_id)),myUserId);
 // Summary is now persisted by the account owner after score changes, not recomputed on list load.
}
async function refreshAdminNotices(){if(!admin)return;const[notices,corrections]=await Promise.all([loadAdminNotices(),loadCorrectionNoticeCounts().catch(error=>{console.warn("修正依頼の件数を取得できませんでした",error);return{pending:0};})]),counts={...notices,corrections:corrections.pending};for(const badge of document.querySelectorAll("[data-admin-count]")){const count=Number(counts[badge.dataset.adminCount])||0;badge.textContent=String(count);badge.hidden=!count;badge.setAttribute("aria-label",`未対応 ${count}件`);}}
for(const button of document.querySelectorAll(".tabs button"))button.addEventListener("click",async()=>{if(button.dataset.tab==="admin"&&!admin)return;showTab(button.dataset.tab);if(button.dataset.tab==="admin"){await Promise.all([renderAdmin(),refreshAdminNotices()]);}if(button.dataset.tab==="users"&&isConfigured){try{await refreshUsers(false);}catch(error){alert(`ユーザー一覧を読み込めませんでした。時間をおいて再試行してください。\n${error.message||error}`);}}});
for(const selector of["#searchInput","#levelFilter","#versionFilter","#medalFilter","#rankFilter","#currentMedalFilter","#currentRankFilter"])$(selector).addEventListener(selector==="#searchInput"?"input":"change",()=>applyFilters(true));
const DEFAULT_SCORE_SORT_ORDER={medal:"asc",version_score:"desc",pop_class:"desc",level:"desc",score:"desc",current_medal:"asc",title:"asc",version:"desc",wiki_difficulty:"desc"};
$("#scoreSortField").addEventListener("change",()=>{$("#scoreSortOrder").value=DEFAULT_SCORE_SORT_ORDER[$("#scoreSortField").value]||"asc";applyFilters(true);});
$("#scoreSortOrder").addEventListener("change",()=>applyFilters(true));
$("#scoreActiveFilterChips").addEventListener("click",event=>{const chip=event.target.closest("[data-clear-filter]");if(chip)clearScoreFilter(chip.dataset.clearFilter);});
$("#scoreFilterToggle").addEventListener("click",()=>toggleScoreDetailPanel("filter"));
$("#scoreSortToggle").addEventListener("click",()=>toggleScoreDetailPanel("sort"));
$("#scoreFilterApplyButton").addEventListener("click",()=>{applyFilters(true);closeScoreDetailPanels();});
$("#scoreSortApplyButton").addEventListener("click",()=>{applyFilters(true);closeScoreDetailPanels();});
$("#scoreFilterResetButton").addEventListener("click",()=>{resetScoreFilters();applyFilters(true);});
$("#scoreSortResetButton").addEventListener("click",()=>{resetScoreSort();applyFilters(true);});
$("#reloadButton").addEventListener("click",event=>{event.currentTarget.classList.add("is-loading");location.reload();});
function setAuthMode(mode){authMode=mode==="register"?"register":"login";const loginMode=authMode==="login",password=$("#authGateForm input[name=password]"),confirmRow=$("#authGatePasswordConfirmRow"),confirmInput=$("#authGateForm input[name=password_confirm]"),notice=$("#authGatePasswordNotice");$("#gateLoginTab").classList.toggle("active",loginMode);$("#gateRegisterTab").classList.toggle("active",!loginMode);$("#gateLoginTab").setAttribute("aria-selected",String(loginMode));$("#gateRegisterTab").setAttribute("aria-selected",String(!loginMode));$("#authGateTitle").textContent=loginMode?"ログイン":"新規登録";$("#authGateForm button[type=submit]").textContent=loginMode?"ログイン":"新規登録";password.autocomplete=loginMode?"current-password":"new-password";password.minLength=loginMode?6:8;password.placeholder=loginMode?"パスワードを入力":"8文字以上で設定";confirmRow.hidden=loginMode;notice.hidden=loginMode;$("#authGateUsernameNotice").hidden=loginMode;confirmInput.required=!loginMode;if(loginMode)confirmInput.value="";$("#authGateError").textContent="";}
$("#gateLoginTab").addEventListener("click",()=>setAuthMode("login"));$("#gateRegisterTab").addEventListener("click",()=>setAuthMode("register"));
$("#syncUpdateCloseButton")?.addEventListener("click",()=>$("#syncUpdateDialog")?.close());
$("#authGateForm").addEventListener("submit",async event=>{event.preventDefault();const formElement=event.currentTarget,form=new FormData(formElement),submit=formElement.querySelector("button[type=submit]"),password=String(form.get("password")||"");$("#authGateError").textContent="";submit.disabled=true;try{if(authMode==="login")await login(form.get("username"),password);else{if(password.length<8)throw new Error("パスワードは8文字以上で入力してください。");if(password!==String(form.get("password_confirm")||""))throw new Error("確認用パスワードが一致しません。");await register(form.get("username"),password);}formElement.reset();setAuthMode("login");await refreshAuth();}catch(error){$("#authGateError").textContent=error.message||error;}finally{submit.disabled=false;}});
$("#logoutButton").addEventListener("click",async()=>{$("#myPageDialog").close();await logout();invalidateUserCache();await refreshAuth();});
$("#manualButton").addEventListener("click",async()=>{if(!await currentUser()){alert("追加依頼を送るにはログインしてください。");return;}$("#songRequestForm").reset();$("#songRequestDialog .error").textContent="";$("#menuDialog").close();$("#songRequestDialog").showModal();});
function openSyncDialog(from){const dialog=$("#syncDialog");dialog.dataset.openedFrom=from;renderSyncBrowserGuide();if($("#menuDialog").open)$("#menuDialog").close();dialog.showModal();$("#syncManualCopy").hidden=true;syncCodeReady();}
$("#syncHelpButton").addEventListener("click",()=>openSyncDialog("menu"));
for(const id of ["#scoreSyncButton","#scoreStartSyncButton"])$(id).addEventListener("click",()=>openSyncDialog("page"));
function updateCoolPerfectPreview(){const button=$("#medalPickerButton"),image=button.querySelector("img"),label=button.querySelector("span"),history=Math.max(0,Number($("#manualHistoryScore").value)||0),current=Math.max(0,Number($("#manualScoreInput").value)||0),cool=Math.max(history,current)===100000,info=medalInfo($("#manualForm [name=medal_code]").value);button.classList.toggle("cool-perfect-active",cool);button.disabled=cool;if(cool){image.src="./assets/cool-perfect.png";image.alt="COOL PERFECT";image.hidden=false;label.hidden=true;}else{image.src=info.url;image.alt=info.label;image.hidden=!info.url;label.textContent=info.url?"":info.label;label.hidden=Boolean(info.url);}button.setAttribute("aria-label",cool?"COOL PERFECT（100000点で自動）":info.label);button.title=cool?"COOL PERFECT（100000点で自動）":info.label;}
function renderManualRank(targetSelector,score,medalCode,labelPrefix){const el=$(targetSelector),numericScore=Math.max(0,Number(score)||0),code=String(medalCode||"none").toLowerCase();if(numericScore<=0&&code==="none"){el.className="rank-text rank-badge is-empty";el.replaceChildren(document.createTextNode("－"));el.setAttribute("aria-label",`${labelPrefix} －`);el.title=`${labelPrefix} －`;return;}const value=rankFromScore(numericScore,medalCode),slug=value.replace("+","plus").toLowerCase(),img=document.createElement("img");img.src=`./assets/ranks/${slug}.png`;img.alt="";img.decoding="async";el.className="rank-text rank-badge";el.replaceChildren(img);el.setAttribute("aria-label",`${labelPrefix} ${value}`);el.title=`${labelPrefix} ${value}`;}
let manualPsrPreviewRequest=0;
function updateRankPreview(){const historyScore=Math.max(0,Number($("#manualHistoryScore").value)||0),historyMedal=$("#manualForm [name=medal_code]").value,currentScore=Math.max(0,Number($("#manualScoreInput").value)||0),status=$("#manualCurrentClearStatus").value,currentMedal=currentMedalCode({version_score:currentScore,current_clear_status:status,current_medal_code:$("#manualCurrentMedal").value});renderManualRank("#manualHistoryRank",historyScore,historyMedal,"歴代ランク");renderManualRank("#manualRank",currentScore,currentMedal,"今作ランク");updateCoolPerfectPreview();const request=++manualPsrPreviewRequest,output=$("#manualPopClass");if(!selectedSong){output.textContent="－";return;}output.textContent=songPopClass(selectedSong,currentScore,status).toFixed(2);}$("#manualScoreInput").addEventListener("input",updateRankPreview);$("#manualHistoryScore").addEventListener("input",updateRankPreview);$("#songTitleInput").addEventListener("input",resizeManualTitle);
$("#manualForm").addEventListener("submit",async event=>{event.preventDefault();if(!selectedSong){$("#manualError").textContent="曲マスターから譜面を選択してください。";return;}const formElement=event.currentTarget,form=new FormData(formElement),historyScore=historyValueForSave(),versionScore=Math.max(0,Math.min(100000,Number(form.get("version_score"))||0)),medalCode=String(form.get("medal_code")||"none"),currentClearStatus=String(form.get("current_clear_status")||"unplayed"),currentMedalCode=String(form.get("current_medal_code")||"none"),row=selectedSong;try{await saveScore(row.song_id||row.id,row.chart,historyScore,versionScore,medalCode,currentClearStatus,currentMedalCode,selectedGameVersion);invalidateUserCache();Object.assign(row,{manual_history_score:historyScore,version_score:versionScore,score:Math.max(Number(row.official_score)||0,historyScore,versionScore),medal_code:medalCode,rank_code:rankFromScore(versionScore,currentMedalCode),current_clear_status:currentClearStatus,current_medal_code:currentMedalCode,source:"manual"});$("#manualDialog").close();formElement.reset();updateRankPreview();selectedSong=null;editingScoreId=null;scoreDataDirty=true;await refreshAuth(false);}catch(error){$("#manualError").textContent=error.message||error;}});
async function openScoreEditor(button){if(!await currentUser()){alert("スコアを登録するにはログインしてください。");return;}const row=scores.find(x=>x.id===button.dataset.editScore);if(!row)return;editingScoreId=row.id;selectedSong=row;$("#songGenreInput").value=row.genre;$("#songTitleInput").value=`${row.title} / ${row.chart} ${row.level}`;$("#manualArtist").textContent=row.artist||"－";$("#manualArtist").title=row.artist||"";$("#manualArtist").hidden=false;$("#manualVersion").textContent=row.version_name||"未設定";$("#manualVersion").title=row.version_name||"未設定";$("#manualVersion").hidden=false;$("#manualWikiDifficulty").textContent=row.wiki_difficulty_text||"未設定";$("#manualWikiDifficulty").title=row.wiki_difficulty_text||"未設定";$("#manualWikiDifficulty").hidden=false;$("#songGenreInput").disabled=true;$("#songTitleInput").disabled=true;setHistoryInput(row);$("#historyScoreGuide").textContent="選択中のゲームバージョンのスコアが上回る場合は同じ値を表示します";$("#manualScoreInput").value=row.version_score||0;const displayRow=currentMedalForNewSong(row);chooseMedal(row.medal_code,false);chooseCurrentMedal(displayRow.current_medal_code||"none",displayRow.current_clear_status,false);updateRankPreview();$("#manualError").textContent="";$("#manualDialog h2").textContent="登録スコアを編集";$("#manualDialog").showModal();requestAnimationFrame(resizeManualTitle);}
$("#scoreList").addEventListener("click",async event=>{const pager=event.target.closest("[data-score-page]");if(pager&&!pager.disabled){scorePage=Number(pager.dataset.scorePage);applyFilters(false);$("#scoreList").scrollIntoView({behavior:"smooth",block:"start"});return;}const button=event.target.closest("[data-edit-score]");if(button)await openScoreEditor(button);});
$("#popclassContent").addEventListener("click",async event=>{const button=event.target.closest("[data-edit-score]");if(button)await openScoreEditor(button);});
$("#scoreList").addEventListener("change",event=>{if(event.target.matches("[data-score-page-select]")){scorePage=Number(event.target.value);applyFilters(false);$("#scoreList").scrollIntoView({behavior:"smooth",block:"start"});}});
$("#masterFileInput").addEventListener("change",async event=>{const file=event.target.files?.[0];if(!file)return;try{const count=await importSongMaster(file);scoreDataDirty=true;await refreshAuth();if(currentAdminTab()==="master")await renderAdmin();alert(`${count}曲を曲マスターへ登録・更新しました。`);}catch(error){alert(`曲マスター投入に失敗しました：${error.message||error}`);}finally{event.target.value="";}});
$("#masterDownloadButton").addEventListener("click",async()=>{try{const count=await downloadSongMaster();alert(`${count}曲の曲マスターをダウンロードしました。`);}catch(error){alert(`曲マスターのダウンロードに失敗しました：${error.message||error}`);}});
function scrollUserPageTop(){const target=$("#usersPanel");if(!target)return;const scroll=()=>{const header=document.querySelector("header"),offset=(header?.getBoundingClientRect().height||0)+8,top=Math.max(0,window.scrollY+target.getBoundingClientRect().top-offset);window.scrollTo({top,behavior:"auto"});document.documentElement.scrollTop=top;document.body.scrollTop=top;};scroll();requestAnimationFrame(()=>requestAnimationFrame(scroll));}
$("#userSearchInput").addEventListener("input",wait(()=>refreshUsers(true).catch(console.error),350));$("#userList").addEventListener("click",async event=>{const star=event.target.closest("[data-rival-id]");if(star){try{await toggleRival(star.dataset.rivalId);rivals=await loadRivals();renderUsers(userRows,userPage,new Set(rivals.map(x=>x.user_id)),myUserId);}catch(error){alert(error.message||error);}return;}const copyButton=event.target.closest("[data-copy-poptomo]");if(copyButton){try{await writeClipboard(copyButton.dataset.copyPoptomo);alert("ポプともIDをコピーしました。");}catch(error){alert(`コピーできませんでした：${error.message||error}`);}return;}const pageButton=event.target.closest("[data-user-page]");if(pageButton&&!pageButton.disabled){userPage=Number(pageButton.dataset.userPage);renderUsers(userRows,userPage,new Set(rivals.map(x=>x.user_id)),myUserId);scrollUserPageTop();}});$("#userList").addEventListener("change",event=>{if(event.target.matches("[data-user-page-select]")){userPage=Number(event.target.value);renderUsers(userRows,userPage,new Set(rivals.map(x=>x.user_id)),myUserId);scrollUserPageTop();}});
$("#userSortField").addEventListener("change",event=>{$("#userSortOrder").value=event.target.value==="username"?"asc":"desc";userPage=1;userPage=renderUsers(userRows,userPage,new Set(rivals.map(x=>x.user_id)),myUserId);});$("#userSortOrder").addEventListener("change",()=>{userPage=1;userPage=renderUsers(userRows,userPage,new Set(rivals.map(x=>x.user_id)),myUserId);});
const feedbackEsc=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
async function renderFeedbackHistory(){const box=$("#feedbackHistory");box.innerHTML='<div class="empty">読み込み中…</div>';try{const rows=await loadFeedbackHistory();box.innerHTML=rows.length?rows.map(x=>`<article class="feedback-history-card"><div class="feedback-card-title"><strong>${x.category==="bug"?"不具合":"要望"}</strong><span class="status ${feedbackEsc(x.status)}">${x.status==="resolved"?"解決済み":x.status==="answered"?"返信済み":"受付済み"}</span></div><p>${feedbackEsc(x.message)}</p>${x.device_name||x.browser_name?`<small>機種：${feedbackEsc(x.device_name||"－")} / ブラウザ：${feedbackEsc(x.browser_name||"－")}</small>`:""}${x.admin_reply?`<div class="admin-reply"><small>管理者からの返信</small>${feedbackEsc(x.admin_reply)}</div>`:""}<time>${new Date(x.created_at).toLocaleString("ja-JP")}</time></article>`).join(""):'<div class="empty">送信履歴はありません。</div>';}catch(error){box.innerHTML=`<p class="error">${feedbackEsc(error.message||error)}</p>`;}}
function populateShareLevels(){const select=$("#shareLevelSelect"),start=$("#shareRangeStartSelect"),end=$("#shareRangeEndSelect"),levels=[...new Set(scores.map(x=>Number(x.level)).filter(Boolean))].sort((a,b)=>b-a),current=select.value,currentStart=start?.value,currentEnd=end?.value,options=levels.map(level=>`<option value="${level}">Lv.${level}</option>`).join("");select.innerHTML=options;if(start)start.innerHTML=options;if(end)end.innerHTML=options;if(levels.includes(Number(current)))select.value=current;if(start&&levels.includes(Number(currentStart)))start.value=currentStart;if(end&&levels.includes(Number(currentEnd)))end.value=currentEnd;if(start&&end&&!currentStart&&!currentEnd&&levels.length){start.value=String(Math.max(...levels));end.value=String(Math.min(...levels));}}
$("#imageShareButton").addEventListener("click",async()=>{if(!await currentUser()){alert("画像共有を利用するにはログインしてください。");return;}populateShareLevels();$("#imageShareStatus").textContent="";$("#menuDialog").close();$("#imageShareDialog").showModal();});
async function runImageShare(button,task){const status=$("#imageShareStatus"),original=button.textContent;button.disabled=true;button.textContent="画像を作成中…";status.textContent="バナー画像などを読み込んでいます。";try{const result=await task();status.textContent=result==="downloaded"?"共有機能が使えないため、画像を保存しました。":result==="cancelled"?"共有をキャンセルしました。":"共有画面を開きました。";}catch(error){status.textContent="";alert(`画像を共有できませんでした：${error.message||error}`);}finally{button.disabled=false;button.textContent=original;}}
$("#sharePopClassButton").addEventListener("click",event=>runImageShare(event.currentTarget,()=>sharePopClassImage(scores,$("#playerName").textContent,officialPopnClass)));
$("#shareLevelButton").addEventListener("click",event=>runImageShare(event.currentTarget,()=>shareLevelMedalImage(scores,$("#shareLevelSelect").value,$("#playerName").textContent)));
$("#shareDistributionButton").addEventListener("click",event=>runImageShare(event.currentTarget,()=>shareMedalDistributionImage(scores,$("#shareRangeStartSelect").value,$("#shareRangeEndSelect").value,$("#playerName").textContent)));
let psrHistoryRows=[];
const psrHistoryDate=value=>new Date(value).toLocaleString("ja-JP",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
async function renderPsrHistory(){const box=$("#psrHistoryList");box.textContent="読み込み中…";try{psrHistoryRows=await listPsrSnapshots();box.innerHTML=psrHistoryRows.length?psrHistoryRows.map(x=>`<article class="psr-history-item"><div><time>${attr(psrHistoryDate(x.created_at))}</time><strong>PSR ${Number(x.total).toFixed(2)}</strong>${x.automatic?'<small>同期時に保存</small>':""}</div><div class="psr-history-actions"><button type="button" data-psr-image="${x.id}">画像</button><button type="button" data-psr-compare="${x.id}">比較</button><button type="button" data-psr-delete="${x.id}">削除</button></div></article>`).join(""):'<p class="empty">保存履歴はありません。</p>';}catch(e){box.textContent=`読み込みに失敗しました：${e.message||e}`;}}
// The list and the PNG preview are separate dialogs. Only a saved snapshot is shown in the preview.
let updateHistoryRows=[],currentUpdateHistory=null,currentUpdateCanvas=null,updateHistoryImagePage=0;
const updateHistoryDate=v=>v?new Date(v).toLocaleString('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'－';
async function refreshUpdateHistoryList(){const list=$("#updateHistoryList"),status=$("#updateHistoryStatus");list.textContent='読み込み中…';try{updateHistoryRows=await listUpdateHistory();list.innerHTML=updateHistoryRows.length?updateHistoryRows.map(row=>`<div class="update-history-entry"><button class="update-history-entry-main" type="button" aria-label="更新履歴の画像を開く" data-update-history-id="${attr(row.id)}"><span><strong>${attr(updateHistoryDate(row.created_at))}</strong><small>${row.previous_saved_at?`${row.source==='sync'?'公式同期':'手動保存'}　${attr(row.game_version_name||'')}　・　${Number(row.changed_count)||0}譜面更新`:`初回保存（基準データ）　${attr(row.game_version_name||'')}`}</small></span><span class="update-history-entry-open">›</span></button><button class="update-history-entry-delete" type="button" data-update-history-delete="${attr(row.id)}" aria-label="この履歴を削除">削除</button></div>`).join(''):'<p class="empty">更新履歴はまだありません。</p>';status.textContent='';}catch(error){list.textContent='';status.textContent=`履歴を読み込めませんでした：${error.message||error}`;}}
async function renderSavedHistoryPage(){const status=$("#updateHistoryImageStatus"),img=$("#updateHistoryImagePreview"),pageCount=Math.max(1,Math.ceil((currentChanges(currentUpdateHistory).length)/HISTORY_IMAGE_PAGE_SIZE));status.textContent='画像を作成しています…';img.hidden=true;currentUpdateCanvas=null;try{const canvas=await renderUpdateHistoryImage(currentUpdateHistory,updateHistoryImagePage);currentUpdateCanvas=canvas;img.src=canvas.toDataURL('image/png');img.hidden=false;status.textContent='';$("#updateHistoryImagePage").textContent=`${updateHistoryImagePage+1} / ${pageCount}`;$("#updateHistoryImagePagination").hidden=pageCount<=1;$("#updateHistoryImagePrev").disabled=updateHistoryImagePage===0;$("#updateHistoryImageNext").disabled=updateHistoryImagePage>=pageCount-1;$("#downloadUpdateHistoryButton").disabled=false;$("#shareUpdateHistoryButton").disabled=false;}catch(error){status.textContent=`画像を表示できませんでした：${error.message||error}`;}}
async function openUpdateHistoryImage(id){const dialog=$("#updateHistoryImageDialog"),status=$("#updateHistoryImageStatus");status.textContent='履歴を読み込んでいます…';$("#updateHistoryDialog").close();dialog.showModal();try{currentUpdateHistory=await getUpdateHistory(id);updateHistoryImagePage=0;await renderSavedHistoryPage();}catch(error){status.textContent=`履歴を開けませんでした：${error.message||error}`;}}
$("#updateHistoryButton").addEventListener('click',async()=>{if(!await currentUser()){alert('ログインしてください。');return;}$("#menuDialog").close();$("#updateHistoryDialog").showModal();await refreshUpdateHistoryList();});
$("#updateHistoryList").addEventListener('click',async event=>{const deleteButton=event.target.closest('[data-update-history-delete]');if(deleteButton){if(deleteButton.disabled)return;if(!confirm('この更新履歴を削除しますか？'))return;deleteButton.disabled=true;$("#updateHistoryStatus").textContent='削除しています…';try{await deleteUpdateHistory(deleteButton.dataset.updateHistoryDelete);await refreshUpdateHistoryList();$("#updateHistoryStatus").textContent='削除しました。';}catch(error){$("#updateHistoryStatus").textContent=`削除できませんでした：${error.message||error}`;deleteButton.disabled=false;}return;}const entry=event.target.closest('[data-update-history-id]');if(entry)openUpdateHistoryImage(entry.dataset.updateHistoryId);});
$("#saveUpdateHistoryButton").addEventListener('click',async event=>{const button=event.currentTarget,status=$("#updateHistoryStatus");button.disabled=true;status.textContent='現在の登録データとの差分を保存しています…';try{const id=await saveUpdateHistory({rows:scores,version:selectedGameVersion,official:officialPopnClass,source:'manual'});await openUpdateHistoryImage(id);}catch(error){status.textContent=`保存できませんでした：${error.message||error}`;}finally{button.disabled=false;}});
$("#updateHistoryImagePrev").addEventListener("click",async()=>{if(updateHistoryImagePage>0){updateHistoryImagePage--;await renderSavedHistoryPage();}});
$("#updateHistoryImageNext").addEventListener("click",async()=>{updateHistoryImagePage++;await renderSavedHistoryPage();});
$("#updateHistoryImageBack").addEventListener('click',async()=>{$("#updateHistoryImageDialog").close();$("#updateHistoryDialog").showModal();await refreshUpdateHistoryList();});
$("#downloadUpdateHistoryButton").addEventListener('click',async()=>{if(!currentUpdateCanvas||!currentUpdateHistory)return;try{await downloadHistoryImage(currentUpdateCanvas,{...currentUpdateHistory,_page:updateHistoryImagePage});}catch(error){$("#updateHistoryImageStatus").textContent=error.message||String(error);}});
$("#shareUpdateHistoryButton").addEventListener('click',async()=>{if(!currentUpdateCanvas||!currentUpdateHistory)return;try{const result=await shareHistoryImage(currentUpdateCanvas,{...currentUpdateHistory,_page:updateHistoryImagePage});if(result==='downloaded')$("#updateHistoryImageStatus").textContent='共有機能が使えないため、画像を保存しました。';else if(result==='cancelled')$("#updateHistoryImageStatus").textContent='共有をキャンセルしました。';}catch(error){if(error?.name!=='AbortError')$("#updateHistoryImageStatus").textContent=error.message||String(error);}});
$("#psrHistoryButton").addEventListener("click",async()=>{if(!await currentUser()){alert("ログインしてください。");return;}$("#menuDialog").close();$("#psrHistoryDialog").showModal();await renderPsrHistory();});
$("#savePsrSnapshotButton").addEventListener("click",async event=>{const button=event.currentTarget;button.disabled=true;try{const saved=await savePsrSnapshot(scores,officialPopnClass);$("#psrHistoryStatus").textContent=saved?"現在のPSRを保存しました。":"対象曲がないため保存できません。";await renderPsrHistory();}catch(e){$("#psrHistoryStatus").textContent=`保存に失敗しました：${e.message||e}`;}finally{button.disabled=false;}});
$("#psrHistoryList").addEventListener("click",async event=>{const button=event.target.closest("button[data-psr-image],button[data-psr-compare],button[data-psr-delete]");if(!button)return;const id=button.dataset.psrImage||button.dataset.psrCompare||button.dataset.psrDelete,snapshot=psrHistoryRows.find(x=>x.id===id);if(!snapshot)return;if(button.dataset.psrDelete){if(!await askConfirm(`${psrHistoryDate(snapshot.created_at)} の履歴を削除しますか？`))return;try{await deletePsrSnapshot(id);await renderPsrHistory();}catch(e){alert(e.message||e);}return;}if(button.dataset.psrImage){try{$("#psrHistoryStatus").textContent="保存時の画像を作成中…";await runImageShare(button,()=>sharePopClassImage(snapshot.rows,$("#playerName").textContent,snapshot.official_popn_class));$("#psrHistoryStatus").textContent="画像の共有・保存処理が完了しました。";}catch(e){$("#psrHistoryStatus").textContent=e.message||String(e);}return;}const comparison=comparePsrSnapshot(snapshot,scores);$("#psrCompareTitle").textContent=`${psrHistoryDate(snapshot.created_at)} と現在を比較`;const sign=n=>n>0?`+${n.toLocaleString("ja-JP")}`:n.toLocaleString("ja-JP");$("#psrCompareContent").innerHTML=`<p class="psr-compare-total">保存時 PSR ${Number(snapshot.total).toFixed(2)} → 現在 ${comparison.current.total.toFixed(2)}</p><p class="psr-history-help">↑ 順位上昇　↓ 順位下降　new 新規対象曲。順位は新曲枠・旧曲枠をそれぞれ比較します。</p>`+comparison.items.map((r,i)=>{const isCurrent=r.version_is_current;const oldGroup=(snapshot.rows||[]).filter(x=>Boolean(x.version_is_current)===Boolean(isCurrent));const newGroup=comparison.current.rows.filter(x=>Boolean(x.version_is_current)===Boolean(isCurrent));const oldPos=oldGroup.findIndex(x=>(x.song_id||x.master_key)===(r.song_id||r.master_key)&&x.chart===r.chart);const newPos=newGroup.findIndex(x=>(x.song_id||x.master_key)===(r.song_id||r.master_key)&&x.chart===r.chart);const movement=oldPos<0?"new":oldPos>newPos?"↑":oldPos<newPos?"↓":"→";return `<article class="psr-compare-row"><span class="psr-compare-rank">${isCurrent?"新":"旧"} ${newPos+1}位 <b>${movement}</b></span><span class="psr-compare-name">${attr(r.title)} <small>${attr(r.chart)} Lv.${Number(r.level)}</small></span><span class="psr-compare-score">${r.previous?`${Number(r.previous.version_score||0).toLocaleString("ja-JP")} → `:"new → "}${Number(r.version_score||0).toLocaleString("ja-JP")}<small>${r.delta===null?"新規":sign(r.delta)}</small></span></article>`;}).join("")+(comparison.removed.length?`<h3>対象外になった曲</h3>`+comparison.removed.map(r=>`<p>${attr(r.title)} / ${attr(r.chart)}（保存時 ${Number(r.version_score||0).toLocaleString("ja-JP")}）</p>`).join(""):"");$("#psrHistoryDialog").close();$("#psrCompareDialog").showModal();});
$("#psrCompareBack").addEventListener("click",()=>{$("#psrCompareDialog").close();$("#psrHistoryDialog").showModal();});
let guideLoadPromise;
async function loadGuideDialog(){
  if($("#guideDialog"))return $("#guideDialog");
  if(!guideLoadPromise){
    guideLoadPromise=(async()=>{
      const response=await fetch("./partials/guide.html?v=20261231003");
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const template=document.createElement("template");
      template.innerHTML=await response.text();
      const dialog=template.content.querySelector("#guideDialog");
      if(!dialog)throw new Error("使い方の内容が見つかりません。");
      document.body.append(dialog);
      bindDialog(dialog);
      return dialog;
    })().catch(error=>{guideLoadPromise=null;throw error;});
  }
  return guideLoadPromise;
}
$("#guideButton").addEventListener("click",async()=>{
  const button=$("#guideButton");
  button.disabled=true;
  try{
    const dialog=await loadGuideDialog();
    $("#menuDialog").close();
    dialog.showModal();
  }catch(error){
    console.error("Guide loading failed",error);
    alert("使い方を読み込めませんでした。通信状況をご確認のうえ、もう一度お試しください。");
  }finally{button.disabled=false;}
});
$("#feedbackButton").addEventListener("click",async()=>{$("#menuDialog").close();$("#feedbackDialog").showModal();await renderFeedbackHistory();});
$("#supportButton").addEventListener("click",()=>{$("#menuDialog").close();$("#supportDialog").showModal();});
$("#bannerRequestButton").addEventListener("click",async()=>{const user=await currentUser();if(!user){alert("バナーを送信するにはログインしてください。");return;}const dialog=$("#bannerRequestDialog"),form=$("#bannerRequestForm"),select=$("#bannerRequestSong"),errorBox=form.querySelector(".error");form.reset();$("#bannerRequestPreview").hidden=true;errorBox.textContent="";select.innerHTML='<option value="">読み込み中…</option>';$("#menuDialog").close();dialog.showModal();try{const songs=await loadBannerRequestSongs();select.innerHTML=songs.length?'<option value="">曲名を選択してください</option>'+songs.map(song=>`<option value="${attr(song.id)}">${attr(song.title)}</option>`).join(""):'<option value="">送信できる曲がありません</option>';select.disabled=!songs.length;$("#bannerRequestSubmit").disabled=!songs.length;}catch(error){select.innerHTML='<option value="">曲一覧を取得できませんでした</option>';select.disabled=true;$("#bannerRequestSubmit").disabled=true;errorBox.textContent=error.message||error;}});
$("#bannerRequestFile").addEventListener("change",event=>{const file=event.target.files?.[0],box=$("#bannerRequestPreview"),img=box.querySelector("img");if(img.dataset.url)URL.revokeObjectURL(img.dataset.url);if(!file){box.hidden=true;img.removeAttribute("src");img.dataset.url="";return;}const url=URL.createObjectURL(file);img.src=url;img.dataset.url=url;box.hidden=false;});
$("#bannerRequestForm").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,errorBox=form.querySelector(".error"),button=$("#bannerRequestSubmit"),songId=$("#bannerRequestSong").value,file=$("#bannerRequestFile").files?.[0];errorBox.textContent="";button.disabled=true;try{await submitBannerRequest(songId,file);form.reset();$("#bannerRequestPreview").hidden=true;$("#bannerRequestDialog").close();alert("バナー画像を管理者へ送信しました。");}catch(error){errorBox.textContent=error.message||error;button.disabled=false;}});
$("#songRequestForm").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,errorBox=form.querySelector(".error"),values=Object.fromEntries(new FormData(form)),charts=[["LIGHT","light_level"],["NORMAL","normal_level"],["HYPER","hyper_level"],["EX","ex_level"]].filter(([,key])=>String(values[key]||"").trim());if(!charts.length){errorBox.textContent="少なくとも1つの譜面レベルを入力してください。";return;}errorBox.textContent="";try{const results=[];for(const[chart,key]of charts)results.push(await submitSongRequest({...values,chart,level:values[key]}));form.reset();$("#songRequestDialog").close();alert(results.every(result=>result==="merged")?"既存の曲マスターに統合しました。":"登録依頼を送信しました。");}catch(error){errorBox.textContent=error.message||error;}});
$("#feedbackForm").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,errorBox=event.currentTarget.querySelector(".error");try{await submitFeedback(Object.fromEntries(new FormData(form)));form.reset();await renderFeedbackHistory();alert("送信しました。");}catch(error){errorBox.textContent=error.message||error;}});
function chooseMedal(code,mirror=true){const info=medalInfo(code),input=$("#manualForm [name=medal_code]"),button=$("#medalPickerButton"),image=button.querySelector("img"),label=button.querySelector("span");input.value=code;image.src=info.url;image.hidden=!info.url;label.textContent=info.url?"":code==="none"?"－":info.label;label.hidden=Boolean(info.url);button.title=info.label;button.setAttribute("aria-label",info.label);$("#medalPicker").hidden=true;if(mirror&&selectedSong?.version_is_current&&selectedGameVersion?.is_current)chooseCurrentMedal(code,"unplayed",false);updateRankPreview();}
// Manual current medals use the same menu as historical medals, but are stored separately.
function currentMedalStatus(code,existingStatus="unplayed"){
 if(code==="none")return "unplayed";
 if(code==="perfect")return "perfect";
 if(code.startsWith("fc_"))return "full_combo";
 if(code.startsWith("clear_bad_"))return "clear";
 if(code==="easy"||code==="long_off")return code;
 if(code.startsWith("failed_"))return "failed";
 return ["unplayed","failed","easy","long_off","clear","full_combo","perfect"].includes(existingStatus)?existingStatus:"failed";
}
function chooseCurrentMedal(code,status="unplayed",mirror=true){
 const selected=MEDALS.some(([value])=>value===code)?code:({perfect:"perfect",full_combo:"fc_21_plus",clear:"clear_bad_21_plus",failed:"failed_0_11",easy:"easy",long_off:"long_off"}[status]||"none");
 const info=medalInfo(selected),button=$("#currentMedalPickerButton"),img=button.querySelector("img"),label=button.querySelector("span");
 $("#manualCurrentMedal").value=selected;$("#manualCurrentClearStatus").value=currentMedalStatus(selected,status);
 img.src=info.url;img.alt=info.label;img.hidden=!info.url;label.textContent=selected==="none"?"－":info.label;label.hidden=Boolean(info.url);
 button.title=info.label;button.setAttribute("aria-label",info.label);button.setAttribute("aria-expanded","false");$("#currentMedalPicker").hidden=true;
 if(mirror&&selectedSong?.version_is_current&&selectedGameVersion?.is_current)chooseMedal(selected,false);
 updateRankPreview();
}
const manualMedals=[...MEDALS.filter(([code])=>code!=="none"),...MEDALS.filter(([code])=>code==="none")];
$("#currentMedalPicker").innerHTML=manualMedals.map(([code,label,file])=>`<button type="button" class="compact-medal-option" data-current-medal="${code}" aria-label="${label}" title="${label}">${file?`<img src="https://eacache.s.konaminet.jp/game/popn/popn29/images/p/howto/more/${file}" alt="">`:`<span class="compact-medal-empty" aria-hidden="true">－</span>`}</button>`).join("");
$("#currentMedalPickerButton").addEventListener("click",()=>{const picker=$("#currentMedalPicker");picker.hidden=!picker.hidden;$("#currentMedalPickerButton").setAttribute("aria-expanded",String(!picker.hidden));$("#medalPicker").hidden=true;});
$("#currentMedalPicker").addEventListener("click",event=>{const b=event.target.closest("[data-current-medal]");if(b)chooseCurrentMedal(b.dataset.currentMedal);});
chooseCurrentMedal("none");
$("#medalPicker").innerHTML=manualMedals.map(([code,label,file])=>`<button type="button" class="compact-medal-option" data-medal="${code}" aria-label="${label}" title="${label}">${file?`<img src="https://eacache.s.konaminet.jp/game/popn/popn29/images/p/howto/more/${file}" alt="">`:`<span class="compact-medal-empty" aria-hidden="true">－</span>`}</button>`).join("");
$("#medalPickerButton").addEventListener("click",()=>{$("#medalPicker").hidden=!$("#medalPicker").hidden;$("#currentMedalPicker").hidden=true;$("#currentMedalPickerButton").setAttribute("aria-expanded","false");});
$("#medalPicker").addEventListener("click",event=>{const button=event.target.closest("[data-medal]");if(button)chooseMedal(button.dataset.medal);});chooseMedal("none");
const filterMedals=[["ALL","全メダル",""],["cool_perfect","COOL PERFECT","./assets/cool-perfect.png"],...MEDALS.filter(([code])=>code!=="none"),...MEDALS.filter(([code])=>code==="none")];
const filterImageUrl=(code,file)=>code==="cool_perfect"?file:file?`https://eacache.s.konaminet.jp/game/popn/popn29/images/p/howto/more/${file}`:"";
// Keep the palette at document level: a nested grid/panel can paint over or clip
// descendants even when their z-index is large (notably on mobile Safari).
const activeMedalFilters=new Set();
function setupMedalFilter(inputId,buttonId,pickerId,description){
 const input=$(inputId),button=$(buttonId),picker=$(pickerId),image=button.querySelector("img"),label=button.querySelector("span"),home=picker.parentElement;
 picker.innerHTML=filterMedals.map(([code,name,file])=>`<button type="button" class="compact-medal-option" data-filter-medal="${code}" title="${name}" aria-label="${name}">${code==="ALL"?'<span class="filter-medal-all">すべて</span>':file?`<img src="${filterImageUrl(code,file)}" alt="">`:'<span class="compact-medal-empty" aria-hidden="true">－</span>'}</button>`).join("");
 const close=()=>{
  picker.hidden=true;button.setAttribute("aria-expanded","false");
  if(picker.parentElement!==home)home.append(picker);
  picker.classList.remove("psm-floating-medal-picker");
  picker.style.removeProperty("left");picker.style.removeProperty("right");picker.style.removeProperty("top");picker.style.removeProperty("width");picker.style.removeProperty("height");picker.style.removeProperty("max-height");
 };
 activeMedalFilters.add({button,picker,close});
 function open(){
  for(const filter of activeMedalFilters)filter.close();
  // Portaling avoids clipping by the filter grid and neighboring sort fields.
  document.body.append(picker);
  picker.classList.add("psm-floating-medal-picker");
  picker.hidden=false;
  picker.style.removeProperty("height");
  picker.style.removeProperty("width");
  picker.style.removeProperty("max-height");
  const rect=button.getBoundingClientRect(),panel=$("#scoresPanel").getBoundingClientRect(),viewport=window.visualViewport,
   leftEdge=viewport?.offsetLeft||0,topEdge=viewport?.offsetTop||0,
   viewWidth=viewport?.width||window.innerWidth,viewHeight=viewport?.height||window.innerHeight,
   width=picker.getBoundingClientRect().width,
   left=Math.max(leftEdge+12,Math.min(panel.left+(panel.width-width)/2,leftEdge+viewWidth-width-12)),
   desiredHeight=picker.scrollHeight,roomBelow=topEdge+viewHeight-rect.bottom-12,roomAbove=rect.top-topEdge-12,
   above=roomBelow<desiredHeight&&roomAbove>roomBelow,
   available=Math.max(44,Math.min(270,above?roomAbove-6:roomBelow-6));
  picker.style.left=`${left}px`;
  picker.style.right="auto";
  picker.style.maxHeight=`${available}px`;
  const actualHeight=picker.getBoundingClientRect().height;
  picker.style.top=`${above?Math.max(topEdge+6,rect.top-actualHeight-6):rect.bottom+6}px`;
  button.setAttribute("aria-expanded","true");
 }
 button.addEventListener("click",()=>picker.hidden?open():close());
 picker.addEventListener("click",event=>{const option=event.target.closest("[data-filter-medal]");if(!option)return;select(option.dataset.filterMedal);close();input.dispatchEvent(new Event("change"));});
 function select(code){const info=code==="ALL"?{label:"全メダル",url:""}:code==="cool_perfect"?{label:"COOL PERFECT",url:"./assets/cool-perfect.png"}:medalInfo(code);input.value=code;image.src=info.url||"";image.hidden=!info.url;label.textContent=code==="ALL"?"全メダル":code==="none"?"－":"";label.hidden=Boolean(info.url);button.title=`${description}：${info.label}`;button.setAttribute("aria-label",`${description}：${info.label}`);picker.querySelectorAll("[data-filter-medal]").forEach(option=>option.setAttribute("aria-pressed",String(option.dataset.filterMedal===code)));}
 select("ALL");
}
setupMedalFilter("#medalFilter","#filterMedalButton","#filterMedalPicker","歴代メダル");
setupMedalFilter("#currentMedalFilter","#filterCurrentMedalButton","#filterCurrentMedalPicker","今作メダル");
const filterRanks=[
 ["ALL","全ランク",""],
 ["S+","S+","splus.png"],["S","S","s.png"],["AAA","AAA","aaa.png"],["AA+","AA+","aaplus.png"],
 ["AA","AA","aa.png"],["A+","A+","aplus.png"],["A","A","a.png"],["B+","B+","bplus.png"],
 ["B","B","b.png"],["C","C","c.png"],["D","D","d.png"],["E","E","e.png"],
 ["UNPLAYED","NO PLAY",""]
];
function setupRankFilter(inputId,buttonId,pickerId,description){
 const input=$(inputId),button=$(buttonId),picker=$(pickerId),image=button.querySelector("img"),label=button.querySelector("span"),home=picker.parentElement;
 const rankUrl=file=>file?`./assets/ranks/${file}`:"";
 picker.innerHTML=filterRanks.map(([code,name,file])=>`<button type="button" class="compact-medal-option rank-filter-option" data-filter-rank="${code}" title="${name}" aria-label="${name}">${code==="ALL"?'<span class="filter-medal-all">すべて</span>':file?`<img src="${rankUrl(file)}" alt="">`:'<span class="compact-medal-empty" aria-hidden="true">－</span>'}</button>`).join("");
 const close=()=>{
  picker.hidden=true;button.setAttribute("aria-expanded","false");
  if(picker.parentElement!==home)home.append(picker);
  picker.classList.remove("psm-floating-medal-picker");
  picker.style.removeProperty("left");picker.style.removeProperty("right");picker.style.removeProperty("top");picker.style.removeProperty("width");picker.style.removeProperty("height");picker.style.removeProperty("max-height");
 };
 activeMedalFilters.add({button,picker,close});
 function open(){
  for(const filter of activeMedalFilters)filter.close();
  document.body.append(picker);
  picker.classList.add("psm-floating-medal-picker");
  picker.hidden=false;
  picker.style.removeProperty("height");picker.style.removeProperty("width");picker.style.removeProperty("max-height");
  const rect=button.getBoundingClientRect(),panel=$("#scoresPanel").getBoundingClientRect(),viewport=window.visualViewport,
   leftEdge=viewport?.offsetLeft||0,topEdge=viewport?.offsetTop||0,
   viewWidth=viewport?.width||window.innerWidth,viewHeight=viewport?.height||window.innerHeight,
   width=picker.getBoundingClientRect().width,
   left=Math.max(leftEdge+12,Math.min(panel.left+(panel.width-width)/2,leftEdge+viewWidth-width-12)),
   desiredHeight=picker.scrollHeight,roomBelow=topEdge+viewHeight-rect.bottom-12,roomAbove=rect.top-topEdge-12,
   above=roomBelow<desiredHeight&&roomAbove>roomBelow,
   available=Math.max(44,Math.min(270,above?roomAbove-6:roomBelow-6));
  picker.style.left=`${left}px`;picker.style.right="auto";picker.style.maxHeight=`${available}px`;
  const actualHeight=picker.getBoundingClientRect().height;
  picker.style.top=`${above?Math.max(topEdge+6,rect.top-actualHeight-6):rect.bottom+6}px`;
  button.setAttribute("aria-expanded","true");
 }
 button.addEventListener("click",()=>picker.hidden?open():close());
 picker.addEventListener("click",event=>{const option=event.target.closest("[data-filter-rank]");if(!option)return;select(option.dataset.filterRank);close();input.dispatchEvent(new Event("change"));});
 function select(code){
  const found=filterRanks.find(([value])=>value===code)||filterRanks[0],name=found[1],file=found[2],url=rankUrl(file);
  input.value=found[0];image.src=url;image.hidden=!url;
  label.textContent=found[0]==="ALL"?"全ランク":found[0]==="UNPLAYED"?"NO PLAY":"";
  label.hidden=Boolean(url);
  button.title=`${description}：${name}`;button.setAttribute("aria-label",`${description}：${name}`);
  picker.querySelectorAll("[data-filter-rank]").forEach(option=>option.setAttribute("aria-pressed",String(option.dataset.filterRank===found[0])));
 }
 select("ALL");
}
setupRankFilter("#rankFilter","#filterRankButton","#filterRankPicker","歴代ランク");
setupRankFilter("#currentRankFilter","#filterCurrentRankButton","#filterCurrentRankPicker","今作ランク");
// A body-level palette must close when the viewport moves or the user taps elsewhere.
document.addEventListener("pointerdown",event=>{for(const filter of activeMedalFilters){if(!filter.picker.hidden&&!filter.picker.contains(event.target)&&!filter.button.contains(event.target))filter.close();}});
window.addEventListener("scroll",()=>{for(const filter of activeMedalFilters)if(!filter.picker.hidden)filter.close();},true);
window.addEventListener("resize",()=>{for(const filter of activeMedalFilters)if(!filter.picker.hidden)filter.close();});
window.visualViewport?.addEventListener("resize",()=>{for(const filter of activeMedalFilters)if(!filter.picker.hidden)filter.close();});
document.addEventListener("keydown",event=>{if(event.key==="Escape")for(const filter of activeMedalFilters)if(!filter.picker.hidden)filter.close();});
async function writeClipboard(text){try{await navigator.clipboard.writeText(text);}catch{const area=document.createElement("textarea");area.value=text;area.style.position="fixed";area.style.opacity="0";document.body.append(area);area.select();const copied=document.execCommand("copy");area.remove();if(!copied)throw new Error("クリップボードへ書き込めませんでした。");}}
async function copyTool(file){const response=await fetch(`./tools/${file}`,{cache:"no-store"});if(!response.ok)throw new Error("コードを読み込めませんでした。");const text=await response.text();await writeClipboard(text);return file.includes("score-sync")?"同期用コードをコピーしました。ブックマークのURL欄へ貼り付けてください。":"抽出コードをコピーしました。公式サイトのConsoleへ貼り付けてください。";}
// The code must already be loaded when the user taps Copy: awaiting fetch may lose
// the browser's transient clipboard permission, particularly on mobile Safari.
let syncBookmarklet="",syncBookmarkletRequest=null;
function prepareSyncBookmarklet(){
  if(syncBookmarklet)return Promise.resolve(syncBookmarklet);
  if(!syncBookmarkletRequest){
    syncBookmarkletRequest=fetch("./tools/popn-score-sync.txt",{cache:"no-store"}).then(async response=>{
      if(!response.ok)throw new Error("同期用コードを読み込めませんでした。");
      const text=(await response.text()).trim();
      if(!text.startsWith("javascript:"))throw new Error("同期用コードが不正です。");
      syncBookmarklet=text;
      return text;
    }).catch(error=>{syncBookmarkletRequest=null;throw error;});
  }
  return syncBookmarkletRequest;
}
function selectAndCopySyncCode(text){
  // A modal dialog makes elements appended to document.body unselectable on some browsers.
  const dialog=$("#syncDialog"),area=document.createElement("textarea");
  area.value=text;area.readOnly=true;area.setAttribute("aria-label","同期用コード");
  Object.assign(area.style,{position:"absolute",top:"0",left:"0",width:"2px",height:"2px",opacity:"0.01",fontSize:"16px"});
  dialog.querySelector("form").append(area);
  let copied=false;
  try{area.focus();area.select();area.setSelectionRange(0,text.length);copied=document.execCommand("copy");}
  catch(error){console.debug("Legacy clipboard copy unavailable",error);}
  finally{area.remove();}
  return copied;
}
function showSyncManualCopy(text){
  const fallback=$("#syncManualCopy"),area=$("#syncManualCode"),status=$("#syncDialog .sync-status");
  area.value=text;fallback.hidden=false;
  status.textContent="自動コピーができませんでした。下のコードを選択してコピーしてください。";
}
function detectSyncBrowser(){
  const ua=navigator.userAgent||"";
  if(/CriOS\//.test(ua)||(/Chrome\//.test(ua)&&!/(?:Edg|OPR|Opera|SamsungBrowser)\//.test(ua)))return "chrome";
  if(/Safari\//.test(ua)&&!/(?:CriOS|Chrome|Chromium|Edg|OPR|Opera|FxiOS|Firefox)\//.test(ua))return "safari";
  return "other";
}
function renderSyncBrowserGuide(){
  const browser=detectSyncBrowser(),badge=$("#syncBrowserBadge"),link=$("#syncOfficialLink"),step4=$("#syncStep4");
  const set=(id,text)=>{$(id).textContent=text;};
  const step2Action=$("#syncStep2Action"),step4Action=$("#syncStep4Action");
  badge.hidden=browser==="other";
  badge.textContent=browser==="safari"?"Safari":browser==="chrome"?"Chrome":"";
  step4.hidden=browser==="other";
  if(browser==="safari"){
    set("#syncStep1Title","同期コードをコピー");
    set("#syncStep1Text","「コードをコピー」を押して、同期用コードをコピーします。");
    set("#syncStep2Title","このページをブックマーク");
    set("#syncStep2Text","Safariの共有ボタンから「ブックマークに追加」を選択し、このページを保存します。");
    set("#syncStep3Title","ブックマークを編集");
    set("#syncStep3Text","ブックマーク名は「同期用ブックマーク」など自由に設定できます。URLをすべて削除し、手順1でコピーしたコードを貼り付けます。");
    set("#syncStep4Title","同期する");
    set("#syncStep4Text","公式サイトを開いたまま、作成した同期用ブックマークを実行します。完了後、このサイトへ戻ると自動保存されます。");
    step4Action.append(link);
  }else if(browser==="chrome"){
    set("#syncStep1Title","同期コードをコピー");
    set("#syncStep1Text","「コードをコピー」を押して、同期用コードをコピーします。");
    set("#syncStep2Title","このページをブックマーク");
    set("#syncStep2Text","Chromeのメニューから「ブックマーク」を選択し、このページを保存します。");
    set("#syncStep3Title","ブックマークを編集");
    set("#syncStep3Text","ブックマーク名は「同期用ブックマーク」など自由に設定できます。URLをすべて削除し、手順1でコピーしたコードを貼り付けます。");
    set("#syncStep4Title","同期する");
    set("#syncStep4Text","公式サイトを開き、アドレスバーにブックマーク名を入力して、表示された候補から作成した同期用ブックマークを選択します。完了後、このサイトへ戻ると自動保存されます。");
    step4Action.append(link);
  }else{
    set("#syncStep1Title","同期用ブックマークの作成");
    set("#syncStep1Text","「コードをコピー」を押し、このページをブックマークしてURL欄をコピーしたコードに置き換えます。");
    set("#syncStep2Title","e-amusementを開く");
    set("#syncStep2Text","公式サイトへログインした状態で曲データページを開きます。");
    set("#syncStep3Title","自動取得・登録");
    set("#syncStep3Text","公式サイト上で作成した同期用ブックマークを実行します。完了後、このサイトへ戻ると自動保存されます。");
    step2Action.append(link);
  }
}
const syncCopyButton=$("#copySyncButton");
function syncCodeReady(){
  const status=$("#syncDialog .sync-status");
  syncCopyButton.disabled=true;
  status.textContent="同期用コードを準備しています…";
  return prepareSyncBookmarklet().then(()=>{
    syncCopyButton.disabled=false;
    status.textContent="コードをコピーできます。";
  }).catch(error=>{
    syncCopyButton.disabled=false;
    status.textContent=`コードの準備に失敗しました：${error.message||error}。もう一度お試しください。`;
  });
}
// Preload once; do not fetch between the user's tap and the clipboard operation.
prepareSyncBookmarklet().catch(()=>{});
syncCopyButton.addEventListener("click",()=>{
  if(!syncBookmarklet){syncCodeReady();return;}
  const status=$("#syncDialog .sync-status");
  $("#syncManualCopy").hidden=true;
  if(selectAndCopySyncCode(syncBookmarklet)){
    status.textContent="コードをコピーしました。ブックマークのURL欄へ貼り付けてください。";
    return;
  }
  if(navigator.clipboard?.writeText){
    // Call writeText in the same tap handler, before any await.
    try{navigator.clipboard.writeText(syncBookmarklet).then(()=>{
      status.textContent="コードをコピーしました。ブックマークのURL欄へ貼り付けてください。";
    }).catch(()=>showSyncManualCopy(syncBookmarklet));}
    catch{showSyncManualCopy(syncBookmarklet);}
  }else showSyncManualCopy(syncBookmarklet);
});
$("#selectSyncCodeButton").addEventListener("click",()=>{
  const area=$("#syncManualCode");area.focus();area.select();area.setSelectionRange(0,area.value.length);
});
$("#myPageButton").addEventListener("click",async()=>{const user=await currentUser();if(!user){alert("マイページを利用するにはログインしてください。");return;}const profile=await loadMyProfile(myUserId);$("#newUsernameInput").value=profile.username;$("#poptomoIdInput").value=profile.poptomo_id||"";$("#poptomoPublicInput").checked=Boolean(profile.poptomo_public);$("#menuDialog").close();$("#myPageDialog").showModal();});
$("#usernameForm").addEventListener("submit",async event=>{event.preventDefault();const errorBox=event.currentTarget.querySelector(".error");try{const name=await changeUsername(new FormData(event.currentTarget).get("username"));invalidateUserCache();$("#playerName").textContent=name;errorBox.textContent="";alert("ユーザー名を変更しました。次回から新しいユーザー名でログインしてください。");}catch(error){errorBox.textContent=error.message||error;}});
$("#passwordForm").addEventListener("submit",async event=>{event.preventDefault();const form=new FormData(event.currentTarget),password=String(form.get("password")||""),confirm=String(form.get("password_confirm")||""),errorBox=event.currentTarget.querySelector(".error");if(password!==confirm){errorBox.textContent="確認用パスワードが一致しません。";return;}try{await changePassword(password);event.currentTarget.reset();errorBox.textContent="";alert("パスワードを変更しました。");}catch(error){errorBox.textContent=error.message||error;}});
document.querySelector('[data-copy-tool="master"]').addEventListener("click",()=>copyTool("popn-master-extractor.txt").then(alert).catch(error=>alert(error.message||error)));
$("#adminClearMyScoresButton").addEventListener("click",async()=>{if(!await askConfirm("管理者アカウントに登録されている全スコアデータを削除しますか？\nこの操作は取り消せません。"))return;try{await clearMyRegisteredScores();invalidateUserCache();scoreDataDirty=true;await refreshAuth();alert("管理者アカウントの登録データをすべて削除しました。");}catch(error){alert(`一括削除に失敗しました：${error.message||error}`);}});
for(const button of document.querySelectorAll("[data-admin-tab]"))button.addEventListener("click",()=>{button.scrollIntoView({block:"nearest",inline:"center"});setAdminTab(button.dataset.adminTab);});
$("#adminSearch").addEventListener("input",wait(event=>setAdminSearch(event.target.value),300));
$("#adminWikiSyncButton").addEventListener("click",async()=>{
  if(!await askConfirm("popn.wiki のLv29〜50難易度表を曲マスターへ同期しますか？\n22レベルを順番に取得して統合します。"))return;
  const button=$("#adminWikiSyncButton"),original=button.textContent;button.disabled=true;button.textContent="同期中…";
  try{
    const result=await syncWikiDifficultyRange({minLevel:29,maxLevel:50,onProgress:({level,index,total})=>{button.textContent=`同期中 Lv${level} (${index}/${total})`;}});
    await renderAdmin();
    const unmatched=(result.unmatched||[]).slice(0,12).map(x=>`・Lv${x.level} ${x.genre} / ${x.title}`).join("\n");
    const failed=(result.failed||[]).map(x=>`・Lv${x.level}: ${x.error}`).join("\n");
    alert(`wiki同期が完了しました。\n対象 Lv29〜50 / 取得 ${result.parsed}件 / 統合 ${result.matched}件 / 未照合 ${result.unmatched_count}件 / 失敗 ${result.failed_count}レベル${unmatched?`\n\n未照合（最大12件）\n${unmatched}`:""}${failed?`\n\n取得失敗\n${failed}`:""}`);
  }catch(error){alert(`wiki同期に失敗しました：${error.message||error}`);}finally{button.disabled=false;button.textContent=original;}
});
for(const selector of["#adminLevelFilter","#adminVersionFilter","#adminChartFilter","#adminBannerFilter"])$(selector).addEventListener("change",()=>setAdminMasterFilters({level:$("#adminLevelFilter").value,version:$("#adminVersionFilter").value,chart:$("#adminChartFilter").value,banner:$("#adminBannerFilter").value}));
function versionSlug(name){const normalized=String(name||"").normalize("NFKD").toLowerCase().replace(/[’'`]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");if(normalized)return normalized;let hash=2166136261;for(const char of String(name||"")){hash^=char.codePointAt(0);hash=Math.imul(hash,16777619);}return`version-${(hash>>>0).toString(16).padStart(8,"0")}`;}
async function openAdminEditor(kind,item={}){adminEdit={kind,item};const fields=$("#adminEditFields");if(kind==="version"){
 if(!item.id){const existing=await loadVersions();const next=Math.max(29,...existing.filter(v=>Number(v.sort_order)<100).map(v=>Number(v.sort_order)||0))+1;item.sort_order=next;}
 $("#adminEditTitle").textContent=item.id?"バージョン編集":"バージョン追加";fields.innerHTML=`<label>表示名<input name="name" required value="${attr(item.name)}"></label><label>識別名<input name="slug" required readonly pattern="[a-z0-9_-]+" value="${attr(item.slug)}"><small>${item.id?"識別名は変更できません。":"表示名から自動入力されます。"}</small></label><label>公式サイトURL（同期対応時は必須）<input name="sync_path" type="url" value="${attr(item.sync_path?`https://p.eagate.573.jp${item.sync_path}`:"")}" placeholder="https://p.eagate.573.jp/game/popn/popn30/"><small>公式サイトの曲データページURLを登録。未登録のURLからは同期できません。</small></label><label>並び順<input name="sort_order" type="number" required value="${item.sort_order??0}"></label><label class="check-row"><input name="is_current" type="checkbox" ${item.is_current?"checked":""}>現行バージョン</label><label class="check-row"><input name="is_active" type="checkbox" ${item.is_active!==false?"checked":""}>有効</label>`;if(!item.id){const nameInput=fields.querySelector('[name="name"]'),slugInput=fields.querySelector('[name="slug"]'),syncSlug=()=>{slugInput.value=versionSlug(nameInput.value);};nameInput.addEventListener("input",syncSlug);syncSlug();}}else{const versions=await loadVersions(),generated=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,"0")).join("");$("#adminEditTitle").textContent=item.id?"曲マスター編集":"曲マスター追加";fields.innerHTML=`<label>曲ID<input name="master_key" readonly value="${attr(item.master_key||generated)}"><small>新規追加時は自動設定されます。</small></label><label>バナー画像URL（任意）<input name="banner_url" type="url" value="${attr(item.banner_url)}" placeholder="https://..."></label><label class="banner-upload">バナー画像をアップロード（任意）<input name="banner_file" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><small>画像を選ぶとURLより優先します（2MB以下）。</small></label><div class="form-grid"><label>ジャンル<input name="genre" required value="${attr(item.genre)}"></label><label>曲名<input name="title" required value="${attr(item.title)}"></label></div><label>アーティスト<input name="artist" required value="${attr(item.artist)}"></label>${(()=>{const wiki=new Map((item.wiki_difficulties||[]).map(row=>[String(row.chart||"").toUpperCase(),row.difficulty_text||""]));return `<div class="master-levels master-levels-with-wiki">${[["LIGHT","light_level"],["NORMAL","normal_level"],["HYPER","hyper_level"],["EX","ex_level"]].map(([label,key])=>`<label>${label}<input name="${key}" type="number" min="1" max="50" value="${item[key]||""}" placeholder="なし">${item.id?`<small class="master-wiki-value">Wiki：${attr(wiki.get(label)||"－")}</small>`:""}</label>`).join("")}</div>${item.id?`<small class="master-wiki-note">Wiki難易度はwiki同期で自動更新されます。</small>`:""}`;})()}<label>カテゴリ<select name="version_id"><option value="">未設定</option>${versions.map(x=>`<option value="${x.id}" ${x.id===item.version_id?"selected":""}>${attr(x.name)}</option>`).join("")}</select></label>`;}$("#adminEditDialog").showModal();}
$("#adminAddButton").addEventListener("click",()=>openAdminEditor(currentAdminTab()==="versions"?"version":"song"));
$("#adminContent").addEventListener("click",async event=>{const song=event.target.closest("[data-edit-song]"),version=event.target.closest("[data-edit-version]"),removeVersion=event.target.closest("[data-delete-version]"),approve=event.target.closest("[data-approve-request]"),approveBanner=event.target.closest("[data-approve-banner]"),rejectBanner=event.target.closest("[data-reject-banner]"),status=event.target.closest("[data-status-id]"),reply=event.target.closest("[data-reply-id]"),exportUser=event.target.closest("[data-export-user]"),remove=event.target.closest("[data-delete-user]"),removeFeedback=event.target.closest("[data-delete-feedback]");try{if(song)await openAdminEditor("song",JSON.parse(decodeURIComponent(song.dataset.editSong)));if(version)await openAdminEditor("version",JSON.parse(decodeURIComponent(version.dataset.editVersion)));if(removeVersion&&await askConfirm(`${decodeURIComponent(removeVersion.dataset.versionName)} を削除しますか？\nこのバージョンが設定されている曲は「カテゴリ：未設定」になります。`)){await deleteVersion(removeVersion.dataset.deleteVersion);scoreDataDirty=true;gameVersions=[];await renderAdmin();await populateAdminMasterFilters();await refreshGameVersions(true);alert("バージョンを削除しました。");}if(approve){await approveSongRequest(approve.dataset.approveRequest);await renderAdmin();await refreshAdminNotices();alert("曲マスターへ登録・統合しました。");}if(approveBanner){await approveBannerRequest(approveBanner.dataset.approveBanner,decodeURIComponent(approveBanner.dataset.bannerPath));await renderAdmin();await refreshAdminNotices();alert("バナーを曲データへ反映しました。");}if(rejectBanner&&await askConfirm("このバナー依頼を却下しますか？")){await rejectBannerRequest(rejectBanner.dataset.rejectBanner);await renderAdmin();await refreshAdminNotices();}if(status){await updateStatus(status.dataset.statusTable,status.dataset.statusId,status.dataset.status);await renderAdmin();await refreshAdminNotices();}if(reply){const message=await askText("ユーザーへの返信を入力してください。");if(message!==null&&message.trim()){await updateStatus("feedback_reports",reply.dataset.replyId,"answered",message.trim());await renderAdmin();await refreshAdminNotices();}}if(removeFeedback&&await askConfirm("この要望・不具合を削除しますか？")){await deleteFeedback(removeFeedback.dataset.deleteFeedback);await renderAdmin();await refreshAdminNotices();alert("削除しました。");}if(exportUser){const name=decodeURIComponent(exportUser.dataset.userName),count=await exportUserScoresCsv(exportUser.dataset.exportUser,name);if(!count)alert("このユーザーには登録データがありません。");}if(remove&&await askConfirm(`${decodeURIComponent(remove.dataset.userName)} を削除しますか？\nスコアなど、このユーザーのデータも削除されます。`)){await deleteUser(remove.dataset.deleteUser);invalidateUserCache();await renderAdmin();alert("ユーザーを削除しました。");}}catch(error){alert(error.message||error);}});
$("#adminContent").addEventListener("click",event=>{const button=event.target.closest("[data-admin-page]");if(button&&!button.disabled)setAdminPage(button.dataset.adminPage);});$("#adminContent").addEventListener("change",event=>{if(event.target.matches("[data-admin-page-select]"))setAdminPage(event.target.value);});
// Correction requests: approve/reject one, or every checked row.
function correctionField(attribute,id){return[...document.querySelectorAll(`#adminContent [${attribute}]`)].find(el=>el.getAttribute(attribute)===id);}
async function decideCorrections(ids,decision){
 let done=0;const failed=[];
 for(const id of ids){
  const songId=correctionField("data-correction-song",id)?.value||"";
  if(decision==="approved"&&!songId){failed.push("対象曲が選ばれていません。");continue;}
  try{await decideSyncCorrection(id,decision,decision==="approved"?songId:null);done++;}catch(error){failed.push(error.message||String(error));}
 }
 if(done&&decision==="approved"){invalidateUserCache();scoreDataDirty=true;}
 await renderAdmin();await refreshAdminNotices();
 alert(`${done}件を${decision==="approved"?"承認":"却下"}しました。${failed.length?`\n処理できなかった依頼：${failed.length}件\n${[...new Set(failed)].join("\n")}`:""}`);
}
$("#adminContent").addEventListener("click",async event=>{
 const button=event.target.closest("[data-correction-decision]");if(!button||button.disabled)return;
 const decision=button.dataset.correctionDecision,id=button.dataset.correctionId;
 if(decision==="approved"&&!correctionField("data-correction-song",id)?.value){alert("登録マスターを選択してください。");return;}
 if(!await askConfirm(decision==="approved"?"公式サイトのジャンル名を曲マスターへ反映しますか？":"この修正依頼を却下しますか？"))return;
 button.disabled=true;await decideCorrections([id],decision);
});
$("#adminCorrectionControls").addEventListener("click",async event=>{
 const select=event.target.closest("[data-correction-select]"),batch=event.target.closest("[data-correction-batch]"),boxes=[...document.querySelectorAll("#adminContent [data-correction-check]:not(:disabled)")];
 if(select){for(const box of boxes)box.checked=select.dataset.correctionSelect==="all";return;}
 if(!batch)return;
 const ids=boxes.filter(box=>box.checked).map(box=>box.dataset.correctionCheck),decision=batch.dataset.correctionBatch;
 if(!ids.length){alert("修正依頼を選択してください。");return;}
 if(!await askConfirm(`選択した${ids.length}件を${decision==="approved"?"承認":"却下"}しますか？`))return;
 batch.disabled=true;try{await decideCorrections(ids,decision);}finally{batch.disabled=false;}
});
$("#adminEditForm").addEventListener("submit",async event=>{event.preventDefault();const raw=Object.fromEntries(new FormData(event.currentTarget)),errorBox=event.currentTarget.querySelector(".error");try{if(adminEdit.kind==="version"){
 const url=String(raw.sync_path||"").trim();
 let syncPath="";
 if(url){const source=new URL(url);const match=source.pathname.match(/^\/game\/popn\/(popn[0-9]+)(?:\/.*)?$/);if(source.origin!=="https://p.eagate.573.jp"||!match)throw new Error("公式サイトURLは https://p.eagate.573.jp/game/popn/popn番号/ 以下を指定してください。");syncPath=`/game/popn/${match[1]}/`;}
 await saveVersion({...raw,sync_path:syncPath,is_current:event.currentTarget.elements.is_current.checked,is_active:event.currentTarget.elements.is_active.checked},adminEdit.item.id);invalidateUserCache();scoreDataDirty=true;gameVersions=[];
 }else{const file=event.currentTarget.elements.banner_file?.files?.[0];if(file)raw.banner_url=await uploadSongBanner(file);await saveSong(raw,adminEdit.item.id);invalidateUserCache();scoreDataDirty=true;}$("#adminEditDialog").close();await refreshGameVersions(adminEdit.kind==="version");await renderAdmin();}catch(error){errorBox.textContent=error.message||error;}});

async function openMenuChild(id){$("#menuDialog").close();$(id).showModal();}
function showRivals(){const list=$("#rivalListContent");$("#rivalCount").textContent=`${rivals.length}/10人`;list.innerHTML=rivals.length?rivals.map(r=>`<div class="rival-entry"><strong>${attr(r.username)}</strong><button type="button" data-remove-rival="${attr(r.user_id)}" class="sub-button">★ 解除</button></div>`).join(""):'<p class="empty">登録したライバルはいません。</p>';}
$("#rivalListButton").addEventListener("click",async()=>{try{rivals=await loadRivals();showRivals();openMenuChild("#rivalListDialog");}catch(e){alert(e.message||e);}});
$("#rivalListContent").addEventListener("click",async event=>{const b=event.target.closest("[data-remove-rival]");if(!b)return;try{await toggleRival(b.dataset.removeRival);rivals=await loadRivals();showRivals();renderUsers(userRows,userPage,new Set(rivals.map(x=>x.user_id)),myUserId);}catch(e){alert(e.message||e);}});
$("#visibilityButton").addEventListener("click",async()=>{try{const p=await loadMyProfile(myUserId),f=$("#visibilityForm");$("#poptomoIdInput").value=p.poptomo_id||"";$("#poptomoPublicInput").checked=Boolean(p.poptomo_public);for(const key of ["highest_clear_public","popn_class_public","psr_public","rival_scores_public","rival_medals_public"])f.elements[key].checked=Boolean(p[key]);openMenuChild("#visibilityDialog");}catch(e){alert(e.message||e);}});
$("#visibilityForm").addEventListener("submit",async event=>{event.preventDefault();const f=event.currentTarget;try{await saveVisibility({poptomo_id:$("#poptomoIdInput").value,poptomo_public:$("#poptomoPublicInput").checked,...Object.fromEntries(["highest_clear_public","popn_class_public","psr_public","rival_scores_public","rival_medals_public"].map(k=>[k,f.elements[k].checked]))});invalidateUserCache();f.querySelector(".error").textContent="";await refreshUsers();alert("公開設定を保存しました。");}catch(e){f.querySelector(".error").textContent=e.message||e;}});
async function openSongDetail(row){
  $("#songDetailTitle").textContent=`${row.title} / ${row.chart} Lv.${row.level}`;
  const box=$("#songDetailContent"),dialog=$("#songDetailDialog"),returnScrollY=window.scrollY;
  box.textContent="ライバルのデータを取得中…";
  dialog.showModal();
  if(!document.body.classList.contains("modal-open")){lockedScroll=returnScrollY;document.body.classList.add("modal-open");document.body.style.top=`-${returnScrollY}px`;}
  try{
    const entries=await rivalSongScores(row.song_id,row.chart);
    const mine={username:"自分",score:row.score,medal_code:row.medal_code};
    // Non-public scores and unplayed scores have no rank and appear after ranked entries.
    const comparison=[mine,...entries].map((entry,index)=>({...entry,originalIndex:index}));
    const validScore=entry=>entry.score!==null&&entry.score!==undefined&&entry.score!==""&&Number.isFinite(Number(entry.score))&&Number(entry.score)>0;
    comparison.sort((a,b)=>{
      const aValid=validScore(a),bValid=validScore(b);
      if(aValid!==bValid)return aValid?-1:1;
      if(aValid&&bValid){const difference=Number(b.score)-Number(a.score);if(difference)return difference;}
      return a.originalIndex-b.originalIndex;
    });
    let previousScore=null,rank=0;
    const header=`<div class="rival-comparison-labels" aria-hidden="true" style="display:grid;grid-template-columns:minmax(42px,auto) minmax(0,1fr) minmax(88px,auto) 44px;align-items:center;gap:10px;padding:0 12px 2px;color:var(--muted);font-size:.76rem;font-weight:700;"><span>順位</span><span>ユーザー</span><span style="text-align:right;">歴代スコア</span><span style="text-align:center;line-height:1.2;">歴代<br>メダル</span></div>`;
    const items=comparison.map((r,index)=>{
      const ranked=validScore(r);
      if(ranked&&Number(r.score)!==previousScore){rank=index+1;previousScore=Number(r.score);}
      const score=r.score==null?"非公開":ranked?Number(r.score).toLocaleString("ja-JP"):"－";
      const info=r.medal_code==null?null:rivalMedalInfo(r.medal_code);
      const medal=info==null?'<span class="rival-medal-private">非公開</span>':r.medal_code==="none"?'<span class="rival-medal-private">－</span>':Number(r.score)===100000?'<img src="./assets/cool-perfect.png" alt="COOL PERFECT" title="COOL PERFECT">':info.url?`<img src="${attr(info.url)}" alt="${attr(info.label)}" title="${attr(info.label)}">`:`<span class="rival-medal-private">${attr(info.label)}</span>`;
      return `<div class="rival-comparison"><span class="rival-position" aria-label="${ranked?`${rank}位`:"順位なし"}">${ranked?`${rank}.`:"－"}</span><strong>${attr(r.username)}</strong><span class="rival-history-score" aria-label="歴代スコア ${attr(score)}">${score}</span><span class="rival-medal">${medal}</span></div>`;
    }).join("");
    box.innerHTML=header+items;
  }catch(e){box.textContent=e.message||String(e);}
}
for(const id of ["#scoreList","#popclassContent"])$(id).addEventListener("click",event=>{if(event.target.closest("button,a,select,input"))return;const card=event.target.closest(".score-card-v300");if(!card)return;const edit=card.querySelector("[data-edit-score]");const row=scores.find(x=>String(x.id)===edit?.dataset.editScore);if(row)openSongDetail(row);});

onAuthChange(()=>refreshAuth(false));
try {
  await refreshAuth();
  window.psmLoading?.status("表示データを確認しています",84);
  await importHash();
  window.psmLoading?.status("表示を仕上げています",94);
  window.psmLoading?.finish();
} catch (error) {
  console.error("Initial loading failed:", error);
  window.psmLoading?.error(error);
}

window.addEventListener("resize",()=>scheduleAdminScoreCardPreview(),{passive:true});
