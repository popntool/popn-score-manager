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
// Share image design follows the existing PSM cards: pale blue surfaces, navy text,
// colored chart labels and compact, readable score/medal/rank changes.
const HISTORY_PALETTE={navy:'#182d61',muted:'#61739b',line:'#cdd7f2',page:'#f3f6ff',lavender:'#edf0ff',pink:'#ffe9f3',green:'#147d53'};
function pill(ctx,x,y,w,h,fill,stroke=null){round(ctx,x,y,w,h,h/2,fill,stroke);}
function dotPattern(ctx,x,y,columns,rows,color,step=16,r=2.5){ctx.fillStyle=color;for(let row=0;row<rows;row++){for(let col=0;col<columns;col++){ctx.beginPath();ctx.arc(x+col*step,y+row*step,r,0,Math.PI*2);ctx.fill();}}}
function drawCompactLabel(ctx,label,x,y,width){
 const labelSize=14;setText(ctx,labelSize,true,HISTORY_PALETTE.muted);ctx.fillText(label,x,y,Math.max(20,width));
}
function maxTextLines(ctx,value,width,maxLines=2,fontSize=21){
 const txt=String(value||'－');setText(ctx,fontSize,true,HISTORY_PALETTE.navy);
 const all=Array.from(txt);const result=[];let line='';
 for(const char of all){
  if(ctx.measureText(line+char).width>width&&line){result.push(line);line=char;}else line+=char;
 }
 if(line)result.push(line);
 if(result.length<=maxLines)return result;
 const shown=result.slice(0,maxLines);let last=shown[maxLines-1];
 while(last.length&&ctx.measureText(last+'…').width>width)last=last.slice(0,-1);
 shown[maxLines-1]=last+'…';return shown;
}
function drawArrow(ctx,x,y){setText(ctx,19,true,'#7d8db0');ctx.fillText('→',x,y);}
function safeRankCode(code){return String(code||'none').toLowerCase();}
function scoreDelta(now,old,digits){
 if(old===null||old===undefined||now===null||now===undefined)return {value:'－',color:HISTORY_PALETTE.muted};
 const diff=Number(now)-Number(old);
 const rounded=diff.toFixed(digits);return {value:`${diff>0?'+':''}${rounded}`,color:diff>0?HISTORY_PALETTE.green:diff<0?'#bf4761':HISTORY_PALETTE.muted};
}
function drawMetric(ctx,{x,y,w,label,value,diff,accent,tint}){
 round(ctx,x,y,w,116,18,'#fff',HISTORY_PALETTE.line);
 pill(ctx,x+18,y+14,8,29,accent);
 fit(ctx,label,x+34,y+28,w-55,18,true,HISTORY_PALETTE.muted);
 fit(ctx,value,x+20,y+81,w-185,40,true,HISTORY_PALETTE.navy);
 if(diff){
  const val=diff.value;setText(ctx,20,true,diff.color);
  const tw=Math.max(70,ctx.measureText(val).width+30);
  pill(ctx,x+w-tw-16,y+61,tw,38,tint);
  fit(ctx,val,x+w-tw,y+81,tw-20,20,true,diff.color);
 }
}
async function drawImageChange(ctx,field,x,y,assetFn){
 const imageW=42,imageH=38;
 const beforeCode=String(field.before||'none'),afterCode=String(field.after||'none');
 const beforeInfo=assetFn(beforeCode),afterInfo=assetFn(afterCode);
 const beforeImage=beforeInfo?.url?await bitmap(beforeInfo.url):null;
 const afterImage=afterInfo?.url?await bitmap(afterInfo.url):null;
 const drawOne=(item,img,ix)=>{
  if(img){const r=Math.min(imageW/img.width,imageH/img.height);ctx.drawImage(img,ix+(imageW-img.width*r)/2,y-imageH/2+(imageH-img.height*r)/2,img.width*r,img.height*r);}
  else{fit(ctx,item?.label||'－',ix+3,y,44,17,true,HISTORY_PALETTE.navy);}
 };
 drawOne(beforeInfo,beforeImage,x);
 drawArrow(ctx,x+49,y);
 drawOne(afterInfo,afterImage,x+82);
}
async function drawCurrentField(ctx,field,x,y,w){
 // Each changed value occupies its own full-width line to avoid overlapping
 // score text with visual medals/ranks, including on Safari.
 const k=field.kind;
 const label=k==='score'?'今作スコア':k==='medal'?'今作メダル':'今作ランク';
 pill(ctx,x,y-17,118,34,k==='score'?'#eaf0ff':k==='medal'?'#fff0f7':'#eff1fc');
 fit(ctx,label,x+12,y,102,15,true,HISTORY_PALETTE.navy);
 const contentX=x+139;
 if(k==='score'){
  setText(ctx,19,true,HISTORY_PALETTE.navy);
  const before=fmt(field.before),after=fmt(field.after);
  const available=w-143;
  let size=19;ctx.font=`700 ${size}px ${FONT}`;
  while(size>15&&ctx.measureText(`${before}  →  ${after}`).width>available){size--;ctx.font=`700 ${size}px ${FONT}`;}
  fit(ctx,`${before}  →  ${after}`,contentX,y,available,size,true,HISTORY_PALETTE.navy);
  return;
 }
 if(k==='medal'){
  await drawImageChange(ctx,field,contentX,y,v=>{const info=medalInfo(v);return {url:info.url,label:v==='none'?'－':info.label};});
  return;
 }
 await drawImageChange(ctx,field,contentX,y,v=>({url:v==='none'?'':rankAsset(v),label:v==='none'?'－':v.toUpperCase()}));
}
export async function renderUpdateHistoryImage(history,page=0){
 const baseline=!history.previous_saved_at;
 const changes=currentChanges(history);
 const pages=Math.max(1,Math.ceil(changes.length/HISTORY_IMAGE_PAGE_SIZE));
 const pageIndex=Math.min(pages-1,Math.max(0,page));
 const entries=changes.slice(pageIndex*HISTORY_IMAGE_PAGE_SIZE,(pageIndex+1)*HISTORY_IMAGE_PAGE_SIZE);
 const W=1180,header=362,rowHeight=164,rowGap=12;
 const cardArea=entries.length?entries.length*(rowHeight+rowGap)-rowGap:138;
 const H=header+cardArea+95;
 const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext('2d');
 const P=HISTORY_PALETTE;
 ctx.fillStyle=P.page;ctx.fillRect(0,0,W,H);
 // Outer poster is a natural extension of the site's white/blue card UI.
 round(ctx,17,17,W-34,H-34,26,'#fff',P.line);
 // Sparse accents use the same chart palette, never unverified data.
 round(ctx,32,32,W-64,86,19,'#f0f3ff');
 round(ctx,32,32,9,86,4,'#e9478e');
 dotPattern(ctx,W-140,52,6,3,'#d7ddfa',15,2.8);
 fit(ctx,baseline?'初回保存（基準データ）':'更新結果',60,76,650,34,true,P.navy);
 pill(ctx,835,53,215,40,'#fff','#d9e1f6');
 fit(ctx,history.source==='sync'?'公式サイト同期':'手動保存',856,73,185,17,true,P.muted);
 // The dates are present once at the top, with balanced spacing.
 pill(ctx,48,132,532,48,'#f6f8ff','#d9e2f8');
 pill(ctx,600,132,532,48,'#f6f8ff','#d9e2f8');
 fit(ctx,`前回保存  ${when(history.previous_saved_at)}`,69,156,485,18,true,P.muted);
 fit(ctx,`今回保存  ${when(history.created_at)}`,620,156,485,18,true,P.muted);
 const classValue=history.official_after===null||history.official_after===undefined?'－':Number(history.official_after).toFixed(2);
 const psrValue=Number(history.psr_after||0).toFixed(2);
 const d1=baseline?{value:'－',color:P.muted}:scoreDelta(history.official_after,history.official_before,2);
 const d2=baseline?{value:'－',color:P.muted}:scoreDelta(history.psr_after,history.psr_before,2);
 drawMetric(ctx,{x:48,y:198,w:392,label:'ポップンクラス',value:classValue,diff:d1,accent:'#8ea3e9',tint:'#eaf7ef'});
 drawMetric(ctx,{x:454,y:198,w:392,label:'PSR',value:psrValue,diff:d2,accent:'#e6a5d4',tint:'#eaf7ef'});
 drawMetric(ctx,{x:860,y:198,w:272,label:'更新譜面数',value:String(changes.length),diff:null,accent:'#f1c657',tint:'#f9f5e6'});
 fit(ctx,baseline?'保存時点の記録':`更新した譜面　${changes.length} 件`,53,343,800,21,true,P.navy);
 if(!entries.length){
  round(ctx,48,header+2,W-96,137,16,'#f8faff','#d9e2f6');
  fit(ctx,baseline?'現在の登録データを基準として保存しました':'前回の保存から今作の変更はありません',84,header+70,980,23,true,P.muted);
 }
 // Load actual song artwork and rank/medal assets before painting. This keeps
 // PNG export deterministic when the same history is opened later.
 await Promise.all(entries.flatMap(row=>[
  bitmap(row.banner_url),
  ...(row.fields||[]).filter(f=>f.kind==='medal').flatMap(f=>[bitmap(medalInfo(f.before).url),bitmap(medalInfo(f.after).url)]),
  ...(row.fields||[]).filter(f=>f.kind==='rank').flatMap(f=>[bitmap(rankAsset(f.before)),bitmap(rankAsset(f.after))])
 ]));
 for(let i=0;i<entries.length;i++){
  const row=entries[i],y=header+i*(rowHeight+rowGap);
  round(ctx,48,y,W-96,rowHeight,17,i%2===0?'#ffffff':'#fbfcff',P.line);
  const color=chartColors[row.chart]||'#8995b3';
  round(ctx,48,y,6,rowHeight,3,color);
  // Banner is rendered entirely (contain), not cropped, regardless of aspect.
  drawBanner(ctx,await bitmap(row.banner_url),67,y+26,240,84);
  pill(ctx,67,y+124,58,27,color);
  fit(ctx,chartLabels[row.chart]||row.chart,83,y+137,35,17,true,'#15233f');
  pill(ctx,135,y+124,63,27,'#eef2fb','#d6def2');
  fit(ctx,String(row.level||'－'),155,y+137,38,17,true,P.navy);
  // Genre and title are next to artwork, independently of the changes.
  fit(ctx,row.genre||'－',326,y+44,305,16,false,P.muted);
  const lines=maxTextLines(ctx,row.title||'－',313,2,23);
  for(let j=0;j<lines.length;j++)fit(ctx,lines[j],326,y+81+j*30,313,23,true,P.navy);
  // The change panel occupies the right edge, as explicitly requested.
  round(ctx,659,y+13,459,rowHeight-26,13,'#f4f7ff','#e0e7f7');
  const fields=row.fields||[];
  const gap=43;
  const top=y+31+(3-fields.length)*gap/2;
  for(let j=0;j<fields.length;j++)await drawCurrentField(ctx,fields[j],677,top+j*gap,428);
 }
 fit(ctx,'Popn Score Manager',52,H-42,600,16,true,'#8190b0');
 if(pages>1)fit(ctx,`${pageIndex+1} / ${pages}`,1034,H-42,100,16,true,P.muted);
 return canvas;
}
export function canvasToBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('画像を作成できませんでした')),'image/png'));}
export async function downloadHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`PSM_更新履歴_${new Date(history.created_at).toISOString().replace(/[:.]/g,'-')}${history._page?`_p${history._page+1}`:''}.png`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export async function shareHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),file=new File([blob],`PSM_更新履歴.png`,{type:'image/png'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){await navigator.share({files:[file],title:'Popn Score Manager 更新履歴'});return;}await downloadHistoryImage(canvas,history);}
