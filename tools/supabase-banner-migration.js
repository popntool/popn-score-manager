// Admin-only migration of APPROVED song banners from Supabase Storage.
// Private banner requests are deliberately excluded.
import {requireDb} from '../js/api/supabase.js';

const PREFIX='./assets/song-banners/';
const FORMATS={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};
const imagePath=/^\.\/assets\/song-banners\/[a-f0-9]{64}\.(?:png|jpg|webp|gif)$/i;
const escapeId=value=>String(value??'').trim();

async function verifiedAdmin(){
 const {data,error}=await requireDb().rpc('is_admin');
 if(error)throw error;
 if(!data)throw new Error('管理者のみ実行できます。');
 return requireDb();
}
async function songRows(db){
 const rows=[];
 for(let from=0;;from+=1000){
  const{data,error}=await db.from('songs').select('id,genre,title,artist,banner_url').order('id').range(from,from+999);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
function supabaseSongPath(url){
 try{
  const u=new URL(url);
  if(u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co'))return null;
  const match=u.pathname.match(/^\/storage\/v1\/object\/public\/song-banners\/(.+)$/);
  if(!match)return null;
  const path=decodeURIComponent(match[1]);
  if(!path||path.split('/').some(segment=>!segment||segment==='.'||segment==='..'))return null;
  return path;
 }catch{return null;}
}
export async function inspectRemainingSupabaseBanners(){
 const db=await verifiedAdmin(),rows=await songRows(db);
 const target=rows.filter(row=>supabaseSongPath(row.banner_url));
 const privateRefs=rows.filter(row=>/\/storage\/v1\/object\/(?:public|sign)\/banner-requests\//.test(String(row.banner_url||'')));
 return {total:rows.length,remaining:target.length,privateRefs:privateRefs.length};
}

// Minimal ZIP (STORE, UTF-8 file names, no compression). Does not load third-party scripts.
const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function zip(files){
 if(files.length>65000)throw new Error('画像数が多すぎます。');
 const encoder=new TextEncoder(),locals=[],centrals=[];let offset=0,centralSize=0;
 for(const file of files){
  const name=encoder.encode(file.name),data=file.data,crc=crc32(data);
  const local=new Uint8Array(30+name.length),ld=new DataView(local.buffer);
  ld.setUint32(0,0x04034b50,true);ld.setUint16(4,20,true);ld.setUint16(6,0x0800,true);
  ld.setUint32(14,crc,true);ld.setUint32(18,data.length,true);ld.setUint32(22,data.length,true);
  ld.setUint16(26,name.length,true);local.set(name,30);locals.push(local,data);
  const central=new Uint8Array(46+name.length),cd=new DataView(central.buffer);
  cd.setUint32(0,0x02014b50,true);cd.setUint16(4,20,true);cd.setUint16(6,20,true);cd.setUint16(8,0x0800,true);
  cd.setUint32(16,crc,true);cd.setUint32(20,data.length,true);cd.setUint32(24,data.length,true);
  cd.setUint16(28,name.length,true);cd.setUint32(42,offset,true);central.set(name,46);
  centrals.push(central);centralSize+=central.length;offset+=local.length+data.length;
 }
 if(offset+centralSize>0xffffffff)throw new Error('ZIPが大きすぎます。');
 const end=new Uint8Array(22),ed=new DataView(end.buffer);
 ed.setUint32(0,0x06054b50,true);ed.setUint16(8,files.length,true);ed.setUint16(10,files.length,true);
 ed.setUint32(12,centralSize,true);ed.setUint32(16,offset,true);
 return new Blob([...locals,...centrals,end],{type:'application/zip'});
}
async function hash(bytes){const digest=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');}
function downloadFile(blob,filename){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}

export async function exportRemainingSupabaseBanners({onProgress}={}){
 const db=await verifiedAdmin(),rows=await songRows(db),targets=rows.filter(row=>supabaseSongPath(row.banner_url));
 if(!targets.length)return {count:0,summary:'Supabaseのsong-bannersを参照している曲はありません。'};
 const files=[],manifestRows=[],cache=new Map();
 // Fail rather than exporting incomplete data; retain original URLs if anything fails.
 for(const row of targets){
  const oldUrl=String(row.banner_url),path=supabaseSongPath(oldUrl);
  if(!cache.has(path)){
   const{data,error}=await db.storage.from('song-banners').download(path);
   if(error||!data)throw new Error(`画像を取得できませんでした：${row.title}（${error?.message||path}）。ZIPを作成していません。`);
   if(data.size>3*1024*1024)throw new Error(`画像が3MBを超えています：${row.title}`);
   const type=String(data.type||'').split(';')[0].toLowerCase();
   if(!FORMATS[type])throw new Error(`対応していない画像形式です：${row.title}（${type||'不明'}）`);
   const bytes=new Uint8Array(await data.arrayBuffer());
   const filename=`${await hash(bytes)}.${FORMATS[type]}`,banner_url=PREFIX+filename;
   cache.set(path,{banner_url,bytes});
  }
  const item=cache.get(path);
  files.push({name:'assets/song-banners/'+item.banner_url.slice(PREFIX.length),data:item.bytes});
  manifestRows.push({id:row.id,genre:row.genre,title:row.title,artist:row.artist,old_banner_url:oldUrl,banner_url:item.banner_url});
  onProgress?.(manifestRows.length,targets.length);
 }
 const uniqueFiles=[...new Map(files.map(file=>[file.name,file])).values()];
 const manifest={format:'psm-supabase-banner-migration-v1',created_at:new Date().toISOString(),count:manifestRows.length,songs:manifestRows};
 const text=new TextEncoder().encode(JSON.stringify(manifest,null,2));
 const blob=zip([...uniqueFiles,{name:'supabase_banner_manifest.json',data:text}]);
 downloadFile(blob,`psm_supabase_banners_${new Date().toISOString().slice(0,10)}.zip`);
 return {count:targets.length,uniqueImages:uniqueFiles.length,summary:`${targets.length}曲 / 画像 ${uniqueFiles.length}枚を出力しました。`};
}

export async function importMigratedSupabaseBanners(file,{onProgress}={}){
 const db=await verifiedAdmin();
 if(!file||file.size>5*1024*1024)throw new Error('5MB以下のsupabase_banner_manifest.jsonを選んでください。');
 let manifest;try{manifest=JSON.parse(await file.text());}catch{throw new Error('対応表のJSONを読み取れません。');}
 if(manifest?.format!=='psm-supabase-banner-migration-v1'||!Array.isArray(manifest.songs)||manifest.songs.length>20000)throw new Error('Supabase移行用の対応表ではありません。');
 const all=await songRows(db),byId=new Map(all.map(row=>[row.id,row]));
 const validated=[],already=[],stale=[],invalid=[],seen=new Set();
 for(const record of manifest.songs){
  const id=escapeId(record?.id),url=String(record?.banner_url||''),old=String(record?.old_banner_url||'');
  const row=byId.get(id);
  if(!id||seen.has(id)||!imagePath.test(url)||!supabaseSongPath(old)){invalid.push(id||'IDなし');continue;}
  seen.add(id);
  if(!row){stale.push(id);continue;}
  if(row.banner_url===url){already.push(id);continue;}
  // Do not overwrite updates made by another admin after export.
  if(row.banner_url!==old){stale.push(id);continue;}
  validated.push({id,old,url});
 }
 if(invalid.length||stale.length)throw new Error(`不正なデータ ${invalid.length}件 / 変更済み・不一致 ${stale.length}件があります。URLを変更していません。再度ZIPを抽出してください。`);
 if(!validated.length)return {updated:0,already:already.length,summary:'更新対象はありません。'};
 const url='https://api.github.com/repos/popntool/popn-score-manager/git/trees/main?recursive=1';
 let response;try{response=await fetch(url,{headers:{Accept:'application/vnd.github+json'},cache:'no-store'});}catch(e){throw new Error(`GitHubのファイル一覧を取得できません：${e.message}`);}
 if(!response.ok)throw new Error(`GitHubファイル一覧取得エラー HTTP ${response.status}。DBは変更していません。`);
 const tree=await response.json();
 if(!Array.isArray(tree.tree)||tree.truncated)throw new Error('GitHubファイル一覧が不完全です。DBは変更していません。');
 const known=new Set(tree.tree.filter(x=>x.type==='blob').map(x=>x.path));
 const missing=validated.filter(x=>!known.has(x.url.slice(2)));
 if(missing.length)throw new Error(`GitHubに未配置の画像が${missing.length}件あります。DBは変更していません（例：${missing[0].url}）。`);
 if(!confirm(`GitHubで${validated.length}曲分の画像を確認しました。\n\nSupabase画像URLをGitHub画像URLに切り替えますか？\n元画像は削除しません。`))return {cancelled:true};
 let updated=0;const errors=[];
 for(const item of validated){
  const{data,error}=await db.from('songs').update({banner_url:item.url}).eq('id',item.id).eq('banner_url',item.old).select('id');
  if(error)errors.push(`${item.id}: ${error.message}`);
  else if(!data?.length)errors.push(`${item.id}: 別の操作で画像URLが変更されました`);
  else updated++;
  onProgress?.(updated+errors.length,validated.length);
 }
 return {updated,already:already.length,errors,summary:`更新 ${updated}曲 / 変更なし ${already.length}曲 / 失敗 ${errors.length}曲`};
}
