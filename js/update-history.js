import {requireDb} from './supabase.js';
import {popClassSelection,rankFromScore} from './scores.js?v=3.3.79';
import {medalInfo} from './ui.js?v=3.2.49';

const fmt=n=>Number(n||0).toLocaleString('ja-JP');
const chartLabels={LIGHT:'L',NORMAL:'N',HYPER:'H',EX:'EX'};
const chartColors={LIGHT:'#3695d5',NORMAL:'#33b75d',HYPER:'#efbd31',EX:'#e9478e'};
const key=r=>`${r.song_id||r.master_key||r.id}|${r.chart}`;
const valid=r=>r&&r.song_id&&!String(r.id||'').startsWith('catalog:')&&String(r.source||'')!=='catalog';
function recorded(r){return Number(r.score)>0||Number(r.version_score)>0||String(r.medal_code||'none')!=='none'||String(r.current_medal_code||'none')!=='none';}
function currentMedal(r){return String(r.current_medal_code||({perfect:'perfect',full_combo:'fc_21_plus',clear:'clear_bad_21_plus',easy:'easy',long_off:'long_off',failed:Number(r.version_score)>0?'failed_0_11':'none'}[r.current_clear_status]||'none'));}
export function historySnapshot(rows){return (rows||[]).filter(r=>valid(r)&&recorded(r)).map(r=>({song_id:r.song_id,chart:String(r.chart||'').toUpperCase(),level:Number(r.level)||0,genre:String(r.genre||''),title:String(r.title||''),banner_url:String(r.banner_url||''),score:Number(r.score)||0,version_score:Number(r.version_score)||0,medal_code:String(r.medal_code||'none'),current_medal_code:currentMedal(r),rank_code:rankFromScore(Number(r.score)||0,r.medal_code),current_rank_code:rankFromScore(Number(r.version_score)||0,currentMedal(r))}));}
const empty=()=>({score:0,version_score:0,medal_code:'none',current_medal_code:'none',rank_code:'none',current_rank_code:'none'});
export function historyDiff(before,after){const old=new Map((before||[]).map(r=>[key(r),r])),newKeys=new Set((after||[]).map(key));const all=[...(after||[]),...(before||[]).filter(r=>!newKeys.has(key(r))).map(r=>({...r,...empty()}))];const changes=[];for(const next of all){const prev=old.get(key(next))||empty();const fields=[];for(const [score,medal,rank,label] of [['version_score','current_medal_code','current_rank_code','今作']]){
  if(Number(prev[score]||0)!==Number(next[score]||0))fields.push({kind:'score',label:`${label}スコア`,before:Number(prev[score])||0,after:Number(next[score])||0});
  if(String(prev[medal]||'none')!==String(next[medal]||'none'))fields.push({kind:'medal',label:`${label}メダル`,before:String(prev[medal]||'none'),after:String(next[medal]||'none')});
  if(Number(prev[score]||0)>0||Number(next[score]||0)>0){if(String(prev[rank]||'none')!==String(next[rank]||'none'))fields.push({kind:'rank',label:`${label}ランク`,before:Number(prev[score]||0)>0?String(prev[rank]||'none'):'none',after:Number(next[score]||0)>0?String(next[rank]||'none'):'none'});}
 }if(fields.length)changes.push({...next,fields});}
 return changes.sort((a,b)=>Number(b.version_score||b.score||0)-Number(a.version_score||a.score||0)||a.title.localeCompare(b.title,'ja'));
}
// Older snapshots can include historical-score changes. Keep their underlying data,
// but the update history is defined exclusively by current-version changes.
export function currentChanges(history){
 return (history?.changes||[]).map(row=>({
  ...row,fields:(row.fields||[]).filter(field=>String(field.label||'').startsWith('今作'))
 })).filter(row=>row.fields.length);
}
const psr=rows=>popClassSelection(rows||[]).total;
export async function listUpdateHistory(versionId=null){const db=requireDb();const{data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw authError||new Error('ログインしてください');let query=db.from('update_histories').select('id,created_at,previous_saved_at,source,game_version_name,game_version_id,official_before,official_after,psr_before,psr_after,changed_count,changes').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100);if(versionId)query=query.eq('game_version_id',versionId);const{data,error}=await query;if(error)throw error;return (data||[]).map(row=>({...row,changed_count:currentChanges(row).length,changes:undefined}));}
export async function getUpdateHistory(id){const db=requireDb();const{data:{user}}=await db.auth.getUser();if(!user)throw new Error('ログインしてください');const{data,error}=await db.from('update_histories').select('*').eq('id',id).eq('user_id',user.id).single();if(error)throw error;return data;}
export async function deleteUpdateHistory(id){const db=requireDb();const{data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw authError||new Error('ログインしてください');const{data,error}=await db.from('update_histories').delete().eq('id',id).eq('user_id',user.id).select('id');if(error)throw error;if(!Array.isArray(data)||!data.some(row=>row.id===id))throw new Error('履歴を削除できませんでした。アクセス権限とSQLの適用を確認してください。');return true;}
export async function saveUpdateHistory({rows,version,official,source='manual',fallbackBefore=null,fallbackOfficial=null}){
 if(!version?.id)throw new Error('ゲームバージョンが選択されていません');const db=requireDb();const{data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw authError||new Error('ログインしてください');
 const{data:prior,error:priorError}=await db.from('update_histories').select('created_at,after_snapshot,official_after,psr_after').eq('user_id',user.id).eq('game_version_id',version.id).order('created_at',{ascending:false}).limit(1);if(priorError)throw priorError;
 const previous=prior?.[0],after=historySnapshot(rows);
 const before=previous?.after_snapshot||after;
 const changes=previous?historyDiff(before,after):[];
 const currentOfficial=Number.isFinite(Number(official))&&official!==null?Number(official):null;
 const currentPsr=psr(rows);
 const record={user_id:user.id,game_version_id:version.id,game_version_name:String(version.name||''),source,previous_saved_at:previous?.created_at||null,official_before:previous?previous.official_after:currentOfficial,official_after:currentOfficial,psr_before:previous?Number(previous.psr_after):currentPsr,psr_after:currentPsr,changed_count:changes.length,before_snapshot:before,after_snapshot:after,changes};
 const{data,error}=await db.from('update_histories').insert(record).select('id').single();if(error)throw error;return data.id;
}

const FONT='system-ui,-apple-system,"Segoe UI","Noto Sans JP",sans-serif';
const setText=(ctx,size=20,bold=false,color='#172953')=>{ctx.font=`${bold?700:500} ${size}px ${FONT}`;ctx.fillStyle=color;ctx.textAlign='left';ctx.textBaseline='middle';};
function fit(ctx,value,x,y,width,size=22,bold=false,color='#172953'){setText(ctx,size,bold,color);const str=String(value??'');if(ctx.measureText(str).width<=width)ctx.fillText(str,x,y);else{let cut=str;while(cut.length&&ctx.measureText(cut+'…').width>width)cut=cut.slice(0,-1);ctx.fillText(cut+'…',x,y);}}
function round(ctx,x,y,w,h,r,fill,stroke=null){ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke();}}
function when(value){return value?new Date(value).toLocaleString('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'－';}
const bitmapCache=new Map();
async function bitmap(url){if(!url)return null;if(bitmapCache.has(url))return bitmapCache.get(url);
 const promise=(async()=>{
  const candidates=[];
  candidates.push(url);
  try{
   const absolute=new URL(url,location.href).href;
   candidates.push(`https://wsrv.nl/?url=${encodeURIComponent(absolute)}&output=png`);
  }catch{}
  for(const candidate of candidates){
   try{const resp=await fetch(candidate,{mode:'cors',signal:AbortSignal.timeout(6500)});if(resp.ok)return await createImageBitmap(await resp.blob());}catch{}
  }
  return null;
 })();bitmapCache.set(url,promise);return promise;}
export const HISTORY_IMAGE_PAGE_SIZE=80;
function drawBanner(ctx,img,x,y,w,h){
 round(ctx,x,y,w,h,12,'#eff3ff','#d9e1f5');
 if(!img){fit(ctx,'NO IMAGE',x+14,y+h/2,w-28,16,false,'#68789c');return;}
 const scale=Math.min(w/img.width,h/img.height);
 const dw=img.width*scale,dh=img.height*scale;
 ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,12);ctx.clip();
 ctx.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
 ctx.restore();
}
function rankAsset(code){const value=String(code||'none').toLowerCase();if(!value||value==='none')return '';return `./assets/ranks/${value.replace(/\+/g,'plus')}.png`;}
async function drawMedalPair(ctx,field,x,y,width){
 fit(ctx,`${field.label}`,x,y,width,18,true,'#52658e');
 let at=x+129;
 for(const [value,last] of [[field.before,false],[field.after,true]]){
  const info=medalInfo(value),icon=await bitmap(info.url),label=info.label||'－';
  if(icon){ctx.drawImage(icon,at,y-16,32,32);at+=38;}else{fit(ctx,label,at,y,70,14,true,'#1e3367');at+=Math.min(72,ctx.measureText(label).width+6);}
  if(!last){fit(ctx,'→',at,y,18,15,true,'#8190b3');at+=18;}
 }
}
async function drawRankPair(ctx,field,x,y,width){
 fit(ctx,`${field.label}`,x,y,width,18,true,'#52658e');
 let at=x+129;
 for(const [value,last] of [[field.before,false],[field.after,true]]){
  const code=String(value||'none');
  const icon=code!=='none'?await bitmap(rankAsset(code)):null;
  if(icon){ctx.drawImage(icon,at,y-18,40,36);at+=44;}else{fit(ctx,'－',at,y,18,15,true,'#1e3367');at+=18;}
  if(!last){fit(ctx,'→',at,y,18,15,true,'#8190b3');at+=18;}
 }
}
async function drawChangeLine(ctx,field,x,y,width){
 if(field.kind==='score'){
  fit(ctx,`${field.label}`,x,y,width,18,true,'#52658e');
  fit(ctx,`${fmt(field.before)} → ${fmt(field.after)}`,x+129,y,width-129,20,true,'#1e3367');
  return;
 }
 if(field.kind==='medal')return drawMedalPair(ctx,field,x,y,width);
 if(field.kind==='rank')return drawRankPair(ctx,field,x,y,width);
}
export async function renderUpdateHistoryImage(history,page=0){
 const isBaseline=!history.previous_saved_at;
 const allEntries=currentChanges(history);
 const totalPages=Math.max(1,Math.ceil(allEntries.length/HISTORY_IMAGE_PAGE_SIZE));
 const pageIndex=Math.min(totalPages-1,Math.max(0,page));
 const entries=allEntries.slice(pageIndex*HISTORY_IMAGE_PAGE_SIZE,(pageIndex+1)*HISTORY_IMAGE_PAGE_SIZE);
 const width=1180,header=260;
 const rowHeights=entries.map(e=>Math.max(126,30+(e.fields||[]).length*33));
 const height=header+Math.max(136,rowHeights.reduce((a,b)=>a+b,0))+38;
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#f4f6ff';ctx.fillRect(0,0,width,height);
 round(ctx,18,18,width-36,height-36,22,'#fff','#cbd5ef');
 // Keep dates in the header, once. No repeated timestamp/version/page footer.
 fit(ctx,isBaseline?'初回保存（基準データ）':'更新結果',50,57,670,32,true);
 fit(ctx,`前回保存：${when(history.previous_saved_at)}`,51,102,510,18,false,'#596b91');
 fit(ctx,`今回保存：${when(history.created_at)}`,580,102,525,18,false,'#596b91');
 const delta=(now,was,digit)=>isBaseline||was===null||was===undefined?'－':`${now-Number(was)>=0?'+':''}${(now-Number(was)).toFixed(digit)}`;
 round(ctx,39,133,1102,109,15,'#f5f7ff','#d8e0f5');
 fit(ctx,'ポップンクラス',61,164,235,18,true,'#53668f');
 fit(ctx,history.official_after===null?'－':Number(history.official_after).toFixed(2),61,207,185,33,true);
 fit(ctx,history.official_after===null?'－':delta(Number(history.official_after),history.official_before,2),246,207,148,23,true,'#16845a');
 fit(ctx,'PSR',469,164,140,18,true,'#53668f');
 fit(ctx,Number(history.psr_after||0).toFixed(2),469,207,173,33,true);
 fit(ctx,delta(Number(history.psr_after||0),history.psr_before,2),652,207,145,23,true,'#16845a');
 fit(ctx,'更新譜面数',920,164,200,18,true,'#53668f');
 fit(ctx,String(allEntries.length),924,207,150,33,true);
 if(!entries.length){fit(ctx,isBaseline?'現在の登録データを基準として保存しました':'前回保存から変更された譜面はありません',62,header+60,1030,24,true,'#69789b');}
 await Promise.all(entries.flatMap(r=>[
  bitmap(r.banner_url),
  ...(r.fields||[]).filter(f=>f.kind==='medal').flatMap(f=>[bitmap(medalInfo(f.before).url),bitmap(medalInfo(f.after).url)]),
  ...(r.fields||[]).filter(f=>f.kind==='rank').flatMap(f=>[bitmap(rankAsset(f.before)),bitmap(rankAsset(f.after))])
 ]));
 let currentY=header;
 for(let i=0;i<entries.length;i++){
  const r=entries[i],y=currentY,rowH=rowHeights[i];currentY+=rowH;
  round(ctx,39,y,1102,rowH-8,12,i%2?'#f8faff':'#fff','#e1e7f5');
  // Single horizontal row: full banner | L/N/H/EX | level | genre/title | current changes.
  drawBanner(ctx,await bitmap(r.banner_url),51,y+22,266,80);
  const c=chartColors[r.chart]||'#8f99b7';
  round(ctx,328,y+28,48,28,7,c);
  fit(ctx,chartLabels[r.chart]||r.chart,337,y+42,36,17,true,'#171f35');
  fit(ctx,String(r.level||'－'),343,y+79,43,21,true,'#1e3367');
  fit(ctx,r.genre||'－',397,y+38,244,16,false,'#617197');
  fit(ctx,r.title||'－',397,y+77,244,23,true);
  const lines=r.fields||[];
  const rightX=676,rightW=449;
  for(let j=0;j<lines.length;j++)await drawChangeLine(ctx,lines[j],rightX,y+30+j*33,rightW);
 }
 return canvas;
}
export function canvasToBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('画像を作成できませんでした')),'image/png'));}
export async function downloadHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`PSM_更新履歴_${new Date(history.created_at).toISOString().replace(/[:.]/g,'-')}${history._page?`_p${history._page+1}`:''}.png`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export async function shareHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),file=new File([blob],`PSM_更新履歴.png`,{type:'image/png'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){await navigator.share({files:[file],title:'Popn Score Manager 更新履歴'});return;}await downloadHistoryImage(canvas,history);}
