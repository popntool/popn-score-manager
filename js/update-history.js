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
export function historyDiff(before,after){const old=new Map((before||[]).map(r=>[key(r),r])),newKeys=new Set((after||[]).map(key));const all=[...(after||[]),...(before||[]).filter(r=>!newKeys.has(key(r))).map(r=>({...r,...empty()}))];const changes=[];for(const next of all){const prev=old.get(key(next))||empty();const fields=[];for(const [score,medal,rank,label] of [['version_score','current_medal_code','current_rank_code','今作'],['score','medal_code','rank_code','歴代']]){
  if(Number(prev[score]||0)!==Number(next[score]||0))fields.push({kind:'score',label:`${label}スコア`,before:Number(prev[score])||0,after:Number(next[score])||0});
  if(String(prev[medal]||'none')!==String(next[medal]||'none'))fields.push({kind:'medal',label:`${label}メダル`,before:String(prev[medal]||'none'),after:String(next[medal]||'none')});
  if(Number(prev[score]||0)>0||Number(next[score]||0)>0){if(String(prev[rank]||'none')!==String(next[rank]||'none'))fields.push({kind:'rank',label:`${label}ランク`,before:Number(prev[score]||0)>0?String(prev[rank]||'none'):'none',after:Number(next[score]||0)>0?String(next[rank]||'none'):'none'});}
 }if(fields.length)changes.push({...next,fields});}
 return changes.sort((a,b)=>Number(b.version_score||b.score||0)-Number(a.version_score||a.score||0)||a.title.localeCompare(b.title,'ja'));
}
const psr=rows=>popClassSelection(rows||[]).total;
export async function listUpdateHistory(versionId=null){const db=requireDb();const{data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw authError||new Error('ログインしてください');let query=db.from('update_histories').select('id,created_at,previous_saved_at,source,game_version_name,game_version_id,official_before,official_after,psr_before,psr_after,changed_count').eq('user_id',user.id).order('created_at',{ascending:false}).limit(100);if(versionId)query=query.eq('game_version_id',versionId);const{data,error}=await query;if(error)throw error;return data||[];}
export async function getUpdateHistory(id){const db=requireDb();const{data:{user}}=await db.auth.getUser();if(!user)throw new Error('ログインしてください');const{data,error}=await db.from('update_histories').select('*').eq('id',id).eq('user_id',user.id).single();if(error)throw error;return data;}
export async function saveUpdateHistory({rows,version,official,source='manual',fallbackBefore=null,fallbackOfficial=null}){
 if(!version?.id)throw new Error('ゲームバージョンが選択されていません');const db=requireDb();const{data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw authError||new Error('ログインしてください');
 const{data:prior,error:priorError}=await db.from('update_histories').select('created_at,after_snapshot,official_after,psr_after').eq('user_id',user.id).eq('game_version_id',version.id).order('created_at',{ascending:false}).limit(1);if(priorError)throw priorError;
 // The first save is a baseline, not an update. Never compare an existing
 // score catalog against an empty history (even after the first official sync).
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
 const promise=(async()=>{for(const candidate of [url,`https://wsrv.nl/?url=${encodeURIComponent(new URL(url,location.href).href)}&output=png`]){try{const resp=await fetch(candidate,{mode:'cors',signal:AbortSignal.timeout(6500)});if(resp.ok)return await createImageBitmap(await resp.blob());}catch{}}return null;})();bitmapCache.set(url,promise);return promise;}
export const HISTORY_IMAGE_PAGE_SIZE=60;
function crop(ctx,img,x,y,w,h){const r=Math.max(w/img.width,h/img.height),iw=img.width*r,ih=img.height*r;ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,10);ctx.clip();ctx.drawImage(img,x+(w-iw)/2,y+(h-ih)/2,iw,ih);ctx.restore();}
async function drawValue(ctx,field,x,y){
 const label=field.label.replace('スコア','得点');
 if(field.kind==='medal'){
  fit(ctx,`${label}：`,x,y,128,16,false,'#52658e');
  let at=x+128;
  for(const [v,last] of [[field.before,false],[field.after,true]]){
   const info=medalInfo(v),icon=await bitmap(info.url),textValue=info.label||'－';
   if(icon){ctx.drawImage(icon,at,y-12,25,25);at+=28;}
   else{fit(ctx,textValue,at,y,75,15,true);at+=Math.min(80,ctx.measureText(textValue).width+7);}
   if(!last){fit(ctx,'→',at,y,25,16,true);at+=26;}
  }
  return;
 }
 const value=v=>field.kind==='score'?fmt(v):(String(v||'none')==='none'?'－':String(v));
 fit(ctx,`${label}：${value(field.before)} → ${value(field.after)}`,x,y,350,17,false,'#1e3367');
}
export async function renderUpdateHistoryImage(history,page=0){
 const isBaseline=!history.previous_saved_at;const allEntries=history.changes||[],totalPages=Math.max(1,Math.ceil(allEntries.length/HISTORY_IMAGE_PAGE_SIZE)),pageIndex=Math.min(totalPages-1,Math.max(0,page)),entries=allEntries.slice(pageIndex*HISTORY_IMAGE_PAGE_SIZE,(pageIndex+1)*HISTORY_IMAGE_PAGE_SIZE),w=1100,header=286,rowHeights=entries.map(e=>Math.max(125,92+Math.ceil((e.fields||[]).length/2)*32)),h=header+Math.max(125,rowHeights.reduce((a,b)=>a+b,0))+80;const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');ctx.fillStyle='#f4f6ff';ctx.fillRect(0,0,w,h);round(ctx,18,18,w-36,h-36,22,'#fff','#cbd5ef');
 round(ctx,38,36,1024,73,14,'#edf2ff');fit(ctx,isBaseline?'Popn Score Manager  |  初回保存（基準データ）':'Popn Score Manager  |  更新結果',58,72,900,32,true);fit(ctx,`${history.source==='sync'?'公式同期':'手動保存'}　${when(history.created_at)}　${history.game_version_name||''}`,48,142,960,19,false,'#5a6c94');
 round(ctx,40,172,1020,94,15,'#f5f7ff','#d8e0f5');const delta=(now,was,digit)=>isBaseline||was===null||was===undefined?'－':`${now-Number(was)>=0?'+':''}${(now-Number(was)).toFixed(digit)}`;fit(ctx,`ポップンクラス  ${history.official_after===null?'－':Number(history.official_after).toFixed(2)}`,58,205,470,27,true);fit(ctx,`増減 ${history.official_after===null?'－':delta(Number(history.official_after),history.official_before,2)}`,58,240,300,18,false,'#20865c');fit(ctx,`PSR  ${Number(history.psr_after||0).toFixed(2)}`,530,205,230,27,true);fit(ctx,`増減 ${delta(Number(history.psr_after||0),history.psr_before,2)}`,530,240,220,18,false,'#20865c');fit(ctx,`更新 ${history.changed_count??entries.length} 譜面`,818,218,230,22,true);
 if(!entries.length){fit(ctx,isBaseline?'初回保存：現在の登録データを基準として保存しました':'前回保存からの更新はありません',62,header+55,900,26,true,'#6a769b');}
 await Promise.all(entries.flatMap(r=>[bitmap(r.banner_url),...(r.fields||[]).filter(f=>f.kind==='medal').flatMap(f=>[bitmap(medalInfo(f.before).url),bitmap(medalInfo(f.after).url)])]));
 let currentY=header;for(let i=0;i<entries.length;i++){const r=entries[i],y=currentY,rowH=rowHeights[i];currentY+=rowH;round(ctx,39,y,1020,rowH-9,12,i%2?'#f8faff':'#fff','#e1e7f5');const im=await bitmap(r.banner_url);if(im)crop(ctx,im,51,y+23,195,70);else{round(ctx,51,y+23,195,70,9,'#e6ebf7');fit(ctx,'NO IMAGE',92,y+57,125,16,false,'#68789c');}
 const c=chartColors[r.chart]||'#8f99b7';round(ctx,257,y+25,51,29,7,c);fit(ctx,chartLabels[r.chart]||r.chart,266,y+39,42,18,true,'#171f35');fit(ctx,String(r.level||'－'),267,y+76,41,21,true);fit(ctx,r.genre,326,y+30,690,15,false,'#617197');fit(ctx,r.title,326,y+61,690,23,true);const fields=r.fields||[];for(let j=0;j<fields.length;j++)await drawValue(ctx,fields[j],326+(j%2)*365,y+91+Math.floor(j/2)*32);}
 fit(ctx,`前回保存：${when(history.previous_saved_at)}　｜　今回保存：${when(history.created_at)}　｜　${pageIndex+1}/${totalPages}`,55,h-52,960,17,false,'#65749a');return canvas;
}
export function canvasToBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('画像を作成できませんでした')),'image/png'));}
export async function downloadHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`PSM_更新履歴_${new Date(history.created_at).toISOString().replace(/[:.]/g,'-')}${history._page?`_p${history._page+1}`:''}.png`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export async function shareHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),file=new File([blob],`PSM_更新履歴.png`,{type:'image/png'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){await navigator.share({files:[file],title:'Popn Score Manager 更新履歴'});return;}await downloadHistoryImage(canvas,history);}
