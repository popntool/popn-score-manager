import{SHARE_TEXT}from'./share-text.js?v=20261231003';
import {requireDb} from './supabase.js';
import {popClassSelection,rankFromScore} from './scores.js?v=20261231003';
import {medalInfo} from './ui.js?v=20261231003';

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
// v3.7.3: before-snapshot references always point into the same immutable
// after_snapshot array. Old histories (null/missing delta) retain their original form.
export function decodeHistoryBefore(history){
 const delta=history?.before_snapshot_delta;
 if(delta==null)return history?.before_snapshot;
 const after=history.after_snapshot;
 if(!Array.isArray(after))throw new Error('更新履歴の保存後データが不正です。');
 if(delta===true)return after;
 if(!Array.isArray(delta))throw new Error('更新履歴の圧縮形式が不正です。');
 return delta.map(item=>{
  if(Number.isInteger(item)&&item>=0&&item<after.length)return after[item];
  if(item&&typeof item==='object'&&!Array.isArray(item))return item;
  throw new Error('更新履歴の保存前データを復元できませんでした。');
 });
}
export async function getUpdateHistory(id){const db=requireDb();const{data:{user}}=await db.auth.getUser();if(!user)throw new Error('ログインしてください');const{data,error}=await db.from('update_histories').select('*').eq('id',id).eq('user_id',user.id).single();if(error)throw error;return {...data,before_snapshot:decodeHistoryBefore(data)};}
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
 // Keep the banner at its existing scale, but match the rectangular border
 // to the *painted image bounds*. The nominal 244x76 cell is taller than a
 // normal wide pop'n banner, which previously created large top/bottom gaps.
 let dx=x,dy=y,dw=w,dh=h;
 if(img){
  const scale=Math.min(w/img.width,h/img.height);
  dw=img.width*scale;dh=img.height*scale;
  dx=x+(w-dw)/2;dy=y+(h-dh)/2;
  ctx.drawImage(img,dx,dy,dw,dh);
 }else{
  ctx.fillStyle='#fff';ctx.fillRect(x,y,w,h);
  fit(ctx,'NO IMAGE',x+20,y+h/2,w-40,16,false,'#68789c');
 }
 ctx.strokeStyle=HISTORY_PALETTE.line;
 ctx.lineWidth=1.5;
 ctx.strokeRect(dx+0.75,dy+0.75,dw-1.5,dh-1.5);
}
function rankAsset(code){const value=String(code||'none').toLowerCase();if(!value||value==='none')return '';return `./assets/ranks/${value.replace(/\+/g,'plus')}.png`;}
// Share image design follows the existing PSM cards: pale blue surfaces, navy text,
// colored chart labels and compact, readable score/medal/rank changes.
const HISTORY_PALETTE={navy:'#182d61',muted:'#61739b',line:'#cdd7f2',page:'#f3f6ff',lavender:'#edf0ff',pink:'#ffe9f3',green:'#147d53'};
function pill(ctx,x,y,w,h,fill,stroke=null){round(ctx,x,y,w,h,h/2,fill,stroke);}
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
// Consistent columns for score, medal and rank: label | before | arrow | after.
// Each value uses the center of its own column (not content-dependent offsets).
const CHANGE_GRID={labelX:770,labelW:112,beforeX:894,beforeW:82,arrowX:986,afterX:1022,afterW:100};
function centerText(ctx,text,x,y,w,fontSize=18,bold=true,color=HISTORY_PALETTE.navy){
 setText(ctx,fontSize,bold,color);
 const value=String(text??'－');let size=fontSize;
 while(size>13&&ctx.measureText(value).width>w-6){size--;setText(ctx,size,bold,color);}
 ctx.textAlign='center';ctx.fillText(value,x+w/2,y);ctx.textAlign='left';
}
function centerAsset(ctx,img,code,x,y,w,h=34){
 if(!img){centerText(ctx,'－',x,y,w,18,true,HISTORY_PALETTE.muted);return;}
 const ratio=Math.min((w-8)/img.width,h/img.height);
 const dw=img.width*ratio,dh=img.height*ratio;
 ctx.drawImage(img,x+(w-dw)/2,y-dh/2,dw,dh);
}
async function drawCurrentField(ctx,field,y){
 const g=CHANGE_GRID;
 const label=field.kind==='score'?'スコア':field.kind==='medal'?'メダル':'ランク';
 const shade=field.kind==='score'?'#eaf0ff':field.kind==='medal'?'#fff0f7':'#eff1fc';
 // Keep a genuine gap between the three label pills. The extra 2px
 // optical offset centers Japanese text inside each colored background.
 pill(ctx,g.labelX,y-13,g.labelW,26,shade);
 centerText(ctx,label,g.labelX,y+2,g.labelW,16,true,HISTORY_PALETTE.navy);
 if(field.kind==='score'){
  centerText(ctx,fmt(field.before),g.beforeX,y+2,g.beforeW,19,true);
  centerText(ctx,fmt(field.after),g.afterX,y+2,g.afterW,19,true);
 }else{
  const item=async(code)=>{
   if(field.kind==='medal'){
    const info=medalInfo(code);
    return info?.url?bitmap(info.url):null;
   }
   return String(code||'none')!=='none'?bitmap(rankAsset(code)):null;
  };
  centerAsset(ctx,await item(field.before),field.before,g.beforeX,y+2,g.beforeW,24);
  centerAsset(ctx,await item(field.after),field.after,g.afterX,y+2,g.afterW,24);
 }
 centerText(ctx,'→',g.arrowX,y+2,24,18,true,'#8492b6');
}
export async function renderUpdateHistoryImage(history,page=0){
 const baseline=!history.previous_saved_at;
 const changes=currentChanges(history);
 const pages=Math.max(1,Math.ceil(changes.length/HISTORY_IMAGE_PAGE_SIZE));
 const pageIndex=Math.min(pages-1,Math.max(0,page));
 const entries=changes.slice(pageIndex*HISTORY_IMAGE_PAGE_SIZE,(pageIndex+1)*HISTORY_IMAGE_PAGE_SIZE);
 const W=1180,header=335,rowHeight=108,rowGap=10;
 const cardArea=entries.length?entries.length*(rowHeight+rowGap)-rowGap:138;
 const H=header+cardArea+75;
 const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext('2d');
 const P=HISTORY_PALETTE;
 ctx.fillStyle=P.page;ctx.fillRect(0,0,W,H);
 // Outer poster is a natural extension of the site's white/blue card UI.
 round(ctx,17,17,W-34,H-34,26,'#fff',P.line);
 // Sparse accents use the same chart palette, never unverified data.
 round(ctx,32,32,W-64,86,19,'#f0f3ff');
 fit(ctx,baseline?'初回保存（基準データ）':'更新結果',60,76,650,34,true,P.navy);
 // Recording source belongs in the history list, not on the shared image.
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
  // A single horizontal song row, matching the site's score/PSR cards.
  // No decorative left-side stripe or separate box around changes.
  // Match the 16px horizontal/vertical card inset, and avoid needless
  // letterboxing by using the original banner's wide aspect ratio.
  drawBanner(ctx,await bitmap(row.banner_url),64,y+16,244,76);
  const color=chartColors[row.chart]||'#8995b3';
  // Compact, vertically centered chart/level stack with 6px separation.
  pill(ctx,334,y+21,60,30,color);
  centerText(ctx,chartLabels[row.chart]||row.chart,334,y+38,60,18,true,'#15233f');
  pill(ctx,334,y+57,60,30,'#eef2fb','#d6def2');
  centerText(ctx,String(row.level||'－'),334,y+74,60,19,true,P.navy);
  const titleLines=maxTextLines(ctx,row.title||'－',315,2,23);
  // Leave a clearer gap between the genre and title without pushing
  // the text above the card's visual center.
  const genreY=titleLines.length===1?y+39:y+25;
  const titleY=titleLines.length===1?y+74:y+58;
  fit(ctx,row.genre||'－',415,genreY,315,16,false,P.muted);
  for(let j=0;j<titleLines.length;j++)fit(ctx,titleLines[j],415,titleY+j*26,315,23,true,P.navy);
  // Columns stay centered vertically for one, two or three updated fields.
  const fields=row.fields||[];
  // Three 26px labels on 30px centers leave a visible 4px gutter.
  const positions=fields.length===1?[y+54]:fields.length===2?[y+39,y+69]:[y+24,y+54,y+84];
  for(let j=0;j<fields.length;j++)await drawCurrentField(ctx,fields[j],positions[j]??(y+82));
 }
 setText(ctx,16,true,'#8190b0');ctx.textAlign='right';ctx.fillText('Popn Score Manager',W-52,H-36);ctx.textAlign='left';
 if(pages>1)fit(ctx,`${pageIndex+1} / ${pages}`,55,H-36,100,16,true,P.muted);
 return canvas;
}
export function canvasToBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('画像を作成できませんでした')),'image/png'));}
export async function downloadHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`PSM_更新履歴_${new Date(history.created_at).toISOString().replace(/[:.]/g,'-')}${history._page?`_p${history._page+1}`:''}.png`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export async function shareHistoryImage(canvas,history){const blob=await canvasToBlob(canvas),file=new File([blob],`PSM_更新履歴.png`,{type:'image/png'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){try{await navigator.share({files:[file],title:'Popn Score Manager 更新履歴',text:SHARE_TEXT});return 'shared';}catch(error){if(error?.name==='AbortError')return 'cancelled';}}await downloadHistoryImage(canvas,history);return 'downloaded';}
