/* pop'n music スコア同期 v3.2.0
 * e-amusementへログインし、同期用ブックマークから実行してください。
 * 実行時に「レベル範囲」または「バージョン」を選択して同期します。
 */
(async()=>{
  'use strict';
  const RETURN_URL='https://popntool.github.io/popn-score-manager/';
  const MOBILE_LIKE=/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent||'')||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4);
  const MAX_PAGE=200;
  // 公式サイトへの同時アクセス数。端末によらず最大6（ブラウザーが1サイトへ同時に開く接続数と同じ）。
  // 応答が遅いときやエラーのときは、adaptiveMap が自動で減らす。
  const PARALLEL_MIN=MOBILE_LIKE?1:2,PARALLEL_INITIAL=4,PARALLEL_MAX=6;
  let parallelLimit=PARALLEL_INITIAL;
  // 混雑の応答（429・5xx）を受けたら、この時刻まで全体で新しいアクセスを止める。
  let pauseUntil=0;
  const REQUEST_TIMEOUT_MS=MOBILE_LIKE?15000:18000;
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const yieldUi=()=>new Promise(resolve=>{
    if(document.visibilityState==='visible'&&typeof requestAnimationFrame==='function')requestAnimationFrame(()=>setTimeout(resolve,0));
    else setTimeout(resolve,0);
  });
  const VERSION_OPTIONS=[
    ['ALL','-1'],["pop'n 家庭用",'0'],["pop'n music",'1'],["pop'n music 2",'2'],["pop'n music 3",'3'],["pop'n music 4",'4'],["pop'n music 5",'5'],["pop'n music 6",'6'],["pop'n music 7",'7'],["pop'n music 8",'8'],["pop'n music 9",'9'],["pop'n music 10",'10'],["pop'n music 11",'11'],["pop'n music 12 いろは",'12'],["pop'n music 13 カーニバル",'13'],["pop'n music 14 FEVER！",'14'],["pop'n music 15 ADVENTURE",'15'],["pop'n music 16 PARTY♪",'16'],["pop'n music 17 THE MOVIE",'17'],["pop'n music 18 せんごく列伝",'18'],["pop'n music 19 TUNE STREET",'19'],["pop'n music 20 fantasia",'20'],["pop'n music Sunny Park",'21'],["pop'n music ラピストリア",'22'],["pop'n music éclale",'23'],["pop'n music うさぎと猫と少年の夢",'24'],["pop'n music peace",'25'],["pop'n music 解明リドルズ",'26'],["pop'n music UniLab",'27'],["pop'n music Jam&Fizz",'28'],["pop'n music High☆Cheers!!",'29'],['BEMANI','BEMANI']
  ];
  const sourceMatch=location.pathname.match(/^\/game\/popn\/(popn[0-9]+)\/playdata\/[^/]+\.html$/);
  if(location.hostname!=='p.eagate.573.jp'||!sourceMatch){alert('対応するe-amusementの曲データページで実行してください。');return;}
  const SOURCE_PATH=`/game/popn/${sourceMatch[1]}/`;

  const sourceNumber=sourceMatch[1].slice(4);
  if(!VERSION_OPTIONS.some(([,value])=>value===sourceNumber))VERSION_OPTIONS.splice(-1,0,[`現行作品 (${sourceMatch[1]})`,sourceNumber]);
  if(window.__POPN_SCORE_SYNC_RUNNING__){alert('同期処理は実行中です。');return;}
  window.__POPN_SCORE_SYNC_RUNNING__=true;

  const state={cancelled:false,failed:false,pages:0,played:0,records:[],started:Date.now()};
  const box=document.createElement('div');
  Object.assign(box.style,{position:'fixed',top:'12px',right:'12px',zIndex:2147483647,width:'min(430px,calc(100vw - 24px))',padding:'14px',border:'3px solid #334b93',borderRadius:'14px',background:'#fff9df',color:'#17244d',fontFamily:'Arial, "Noto Sans JP", "Yu Gothic", Meiryo, sans-serif',fontSize:'14px',fontWeight:'700',lineHeight:'1.5',boxShadow:'0 6px 24px #0006'});
  box.className='popn-score-sync-box';
  const style=document.createElement('style');
  style.textContent='.popn-score-sync-box,.popn-score-sync-box *{font-family:Arial,"Noto Sans JP","Yu Gothic",Meiryo,sans-serif;box-sizing:border-box}.popn-score-sync-box button,.popn-score-sync-box select,.popn-score-sync-box input{font:inherit}.popn-score-sync-box button{font-weight:700}';
  document.head.appendChild(style);
  document.body.appendChild(box);

  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean=v=>String(v??'').replace(/\u00a0/g,' ').replace(/[\t\r\n ]+/g,' ').trim();
  const normalize=v=>clean(v).normalize('NFKC').replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g,'').toLocaleLowerCase('ja-JP');
  async function masterKey({genre,title,artist}){const source=[normalize(genre),normalize(title),normalize(artist)].join('|');const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');}
  function code(img,prefix){const src=img?.getAttribute('src')||'';const file=src.split('/').pop()?.split('?')[0]||'';return file.replace(/\.[^.]+$/,'').replace(new RegExp(`^${prefix}(?:_big)?_`,'i'),'');}
  function number(text){const match=clean(text).replace(/,/g,'').match(/\d{1,6}/);return match?Number(match[0]):0;}
  async function getDoc(url,label,retry=3,hooks=null){
    const started=performance.now();
    for(let attempt=0;;attempt++){
      while(!state.cancelled&&performance.now()<pauseUntil)await sleep(pauseUntil-performance.now());
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort('timeout'),REQUEST_TIMEOUT_MS);
      try{
        const r=await fetch(url,{credentials:'include',cache:'no-store',signal:controller.signal});
        if(r.ok){
          const text=await r.text();
          if(/ログインしてください|コースへの加入が必要/.test(text))throw new Error('ログイン状態を確認してください。');
          hooks?.success?.({elapsed:performance.now()-started,attempt,status:r.status});
          return new DOMParser().parseFromString(text,'text/html');
        }
        const retryable=[429,500,502,503,504].includes(r.status);
        if(attempt>=retry||!retryable)throw new Error(`${label}: HTTP ${r.status}`);
        hooks?.retry?.({status:r.status,attempt,reason:'http'});
        const retryAfter=Math.min(10000,Math.max(0,Number(r.headers.get('Retry-After'))||0)*1000);
        pauseUntil=Math.max(pauseUntil,performance.now()+Math.max(retryAfter,1000*(attempt+1)));
      }catch(error){
        const timedOut=error?.name==='AbortError'||controller.signal.aborted;
        const networkError=error instanceof TypeError;
        if(!timedOut&&!networkError)throw error;
        if(attempt>=retry)throw new Error(`${label}: ${timedOut?'通信がタイムアウトしました':'通信に失敗しました'}`);
        hooks?.retry?.({status:0,attempt,reason:timedOut?'timeout':'network'});
        await sleep(500*(attempt+1));
      }finally{clearTimeout(timer);}
    }
  }

  async function fetchPopnClass(){
    const doc=await getDoc(new URL(`${SOURCE_PATH}playdata/index.html`,location.origin),'ポップンクラス');
    const node=doc.querySelector('#popnclass');
    const match=clean(node?.textContent).replace(/,/g,'').match(/\d+(?:\.\d+)?/);
    if(!match)throw new Error('公式ポップンクラスを取得できませんでした。');
    const value=Number(match[0]);
    if(!Number.isFinite(value)||value<0)throw new Error('公式ポップンクラスの値が不正です。');
    return value;
  }

  function chooseScope(){
    const levelOptions=Array.from({length:50},(_,i)=>`<option value="${i+1}">${i+1}</option>`).join('');
    const versions=VERSION_OPTIONS.map(([name,value])=>`<option value="${esc(value)}">${esc(name)}</option>`).join('');
    box.innerHTML=`<b style="font-size:16px">ポップン スコア同期</b><div style="margin:8px 0 10px;font-weight:normal">同期するレベルかバージョンを選択してください。</div>
      <label style="display:flex;align-items:center;gap:8px;margin:8px 0"><input type="radio" name="popn-sync-mode" value="level" checked>レベル
        <select data-min style="margin-left:auto;padding:4px">${levelOptions}</select><span>～</span><select data-max style="padding:4px">${levelOptions}</select>
      </label>
      <label style="display:flex;align-items:center;gap:8px;margin:8px 0"><input type="radio" name="popn-sync-mode" value="version">バージョン
        <select data-version style="margin-left:auto;max-width:260px;padding:4px">${versions}</select>
      </label>
      <div style="display:flex;align-items:center;width:100%;gap:8px;margin-top:12px"><button data-cancel type="button">中止</button><button data-start type="button" style="margin-left:auto">同期する</button></div>`;
    const minSel=box.querySelector('[data-min]'),maxSel=box.querySelector('[data-max]'),versionSel=box.querySelector('[data-version]');
    minSel.value='1';maxSel.value='50';
    const setMode=mode=>{box.querySelector(`input[value="${mode}"]`).checked=true;};
    const rebuildMax=()=>{const min=Number(minSel.value),previous=Math.max(min,Number(maxSel.value)||min);maxSel.innerHTML=Array.from({length:51-min},(_,i)=>{const v=min+i;return `<option value="${v}" ${v===previous?'selected':''}>${v}</option>`;}).join('');};
    minSel.addEventListener('change',()=>{setMode('level');rebuildMax();});
    maxSel.addEventListener('change',()=>setMode('level'));
    versionSel.addEventListener('change',()=>setMode('version'));
    return new Promise(resolve=>{
      box.querySelector('[data-cancel]').onclick=()=>{state.cancelled=true;box.remove();window.__POPN_SCORE_SYNC_RUNNING__=false;resolve(null);};
      box.querySelector('[data-start]').onclick=()=>{const mode=box.querySelector('input[name="popn-sync-mode"]:checked')?.value||'level';resolve(mode==='level'?{mode,min:Number(minSel.value),max:Number(maxSel.value)}:{mode,value:versionSel.value});};
    });
  }

  function listUrl(target,page){
    const isLevel=target.kind==='level';
    // レベル指定は mu_lv.html、バージョン/BEMANI指定は公式画面と同じ mu_top.html を使う。
    const u=new URL(`${SOURCE_PATH}playdata/${isLevel?'mu_lv':'mu_top'}.html`,location.origin);
    const params={
      page:String(page),
      version:String(target.version??-1),
      bemani:String(target.bemani??0),
      category:'0',
      keyword:'',
      sort:isLevel?'none':'music'
    };
    if(isLevel)params.lv=String(target.lv);
    else params.sort_type='up';
    u.search=new URLSearchParams(params);
    return u;
  }

  function historyCell(cell){
    const images=[...(cell?.querySelectorAll('img')||[])];
    const text=clean(cell?.querySelector('.play_value')?.textContent||cell?.querySelector('p')?.textContent||cell?.textContent||'');
    const match=text.replace(/,/g,'').match(/(?:^|\D)(\d{1,6})(?:\D|$)/);
    return {
      score:match?Math.min(100000,Number(match[1])||0):0,
      medal_code:code(images.find(i=>/meda_/i.test(i.getAttribute('src')||'')),'meda')||'none',
      rank_code:code(images.find(i=>/rank_/i.test(i.getAttribute('src')||'')),'rank')||'none'
    };
  }
  function hasPlayedHistory(row){
    return Number(row?.score)>0
      || String(row?.medal_code||'none').toLowerCase()!=='none'
      || String(row?.rank_code||'none').toLowerCase()!=='none';
  }

  async function parseList(doc){
    const anchors=[...doc.querySelectorAll('a[href*="mu_detail.html"]')].filter(a=>/[?&]no=/.test(a.getAttribute('href')||''));
    const items=[];
    const seenLi=new Set();
    for(const a of anchors){
      const li=a.closest('li');if(!li||seenLi.has(li))continue;seenLi.add(li);
      const d=[...li.children].filter(e=>e.tagName==='DIV');
      const info=[...d[0]?.querySelectorAll('p')||[]].map(p=>clean(p.textContent));
      const base={genre:info[0]||'',title:clean(a.textContent),artist:info[1]||'',detail_url:new URL(a.getAttribute('href'),location.origin).href};
      if(!base.title||!base.genre||!base.artist)continue;

      // バージョン/BEMANI一覧(mu_top.html)は、1曲につき LIGHT/NORMAL/HYPER/EX の4セルを持つ。
      // 各セルの medal/rank/score をそのまま歴代データとして取得する。
      // mu_top.html は曲情報の直後に「でっかポップ君」列があり、その後に
      // LIGHT / NORMAL / HYPER / EX の4列が並ぶ。末尾4セルだけを譜面として扱う。
      const songCells=d.slice(-4);
      if(d.length>=6&&songCells.length===4&&songCells.every(cell=>cell.querySelector('img[src*="meda_"]'))){
        for(const [index,chart] of ['LIGHT','NORMAL','HYPER','EX'].entries()){
          const history=historyCell(songCells[index]);
          // The official list already tells us whether this chart has ever been played.
          // Never-played charts do not need a detail request or a site-side save.
          if(!hasPlayedHistory(history))continue;
          items.push({...base,level:0,chart,...history});
        }
        continue;
      }

      // レベル一覧(mu_lv.html)は従来どおり1行=1譜面。
      if(d.length<4)continue;
      const chart=clean(d[1]?.textContent).toUpperCase();
      const levelText=clean(d[2]?.textContent);
      const level=Number(levelText);
      if(!['LIGHT','NORMAL','HYPER','EX'].includes(chart)||!Number.isFinite(level)||level<1||level>50)continue;
      // mu_lv may have an extra column. Identify the score cell from its medal/rank
      // images rather than assuming the fourth div always contains the play result.
      // An actual 0-score FAILED entry is still played if a FAILED medal is present.
      const scoreCells=d.slice(3).filter(cell=>cell.querySelector('img[src*="meda_"]'));
      const scoreCell=scoreCells[0]||d[3];
      const history=historyCell(scoreCell);
      const item={...base,level,chart,...history};
      if(!hasPlayedHistory(item))continue;
      items.push(item);
    }
    // A version list can contain four charts for the same song. Hash the song identity once,
    // not once per chart, to avoid unnecessary crypto work on mobile browsers.
    const identity=v=>[v.genre,v.title,v.artist].map(normalize).join('|');
    const unique=new Map();
    for(const item of items){const key=identity(item);if(!unique.has(key))unique.set(key,masterKey(item));}
    const resolved=new Map(await Promise.all([...unique].map(async([key,promise])=>[key,await promise])));
    if(anchors.length&&items.length===0){
      console.warn('公式曲一覧に譜面が見つかりましたが、プレー済みデータは0件です。', {url:doc.URL,anchors:anchors.length});
    }
    // The page may contain only unplayed charts. That is NOT the end of pagination.
    const options=[...doc.querySelectorAll('#s_page option')];
    const pageNumbers=options.map(option=>Number(option.value)).filter(Number.isInteger);
    const lastPage=pageNumbers.length?Math.max(...pageNumbers):null;
    return {rows:items.map(item=>({master_key:resolved.get(identity(item)),...item})),
      anchorCount:anchors.length,lastPage,
      signature:anchors.map(a=>a.getAttribute('href')).sort().join('\n')};
  }

  // 最初に各カテゴリの1ページ目を読み、そこで分かった残りのページを全カテゴリまとめて同時に取得する。
  async function scanTargets(targets,onProgress){
    const scans=targets.map(target=>({target,seen:new Set(),pages:[],lastPage:null}));
    let pagesTotal=targets.length,pagesDone=0;
    const accept=(scan,page,parsed)=>{
      const {target}=scan;
      // An empty *played* list is expected on pages made up entirely of unplayed songs.
      // Only an empty official song list (or the final pagination option) ends the scan.
      if(parsed.anchorCount===0){
        if(page===0)throw new Error(`${target.label}: 公式一覧の楽曲を取得できませんでした。`);
        if(scan.lastPage!==null||(parsed.lastPage!==null&&page<=parsed.lastPage))
          throw new Error(`${target.label}: ${page+1}ページ目の曲一覧が空です。`);
        return false;
      }
      if(scan.seen.has(parsed.signature)){
        // The official site may return the final page for an out-of-range request.
        if(scan.lastPage!==null||(parsed.lastPage!==null&&page<=parsed.lastPage))
          throw new Error(`${target.label}: ${page+1}ページ目に同一の曲一覧が返されました。`);
        return false;
      }
      scan.seen.add(parsed.signature);
      scan.pages[page]=parsed.rows;
      state.pages++;state.played+=parsed.rows.length;
      return true;
    };
    const load=async(scan,page,hooks)=>parseList(await getDoc(listUrl(scan.target,page),`${scan.target.label} page=${page}`,3,hooks));
    const tooLong=target=>new Error(`${target.label}: 曲一覧が${MAX_PAGE}ページを超えたため、安全のため同期を中止しました。`);
    const report=()=>onProgress(++pagesDone,pagesTotal);
    const rest=[];
    // 後のページで総ページ数が増えて見えた場合も、増えた分を読み残さない。
    const queuePages=(scan,lastPage)=>{
      if(lastPage>=MAX_PAGE)throw tooLong(scan.target);
      while(scan.lastPage<lastPage){rest.push({scan,page:++scan.lastPage});pagesTotal++;}
    };
    await adaptiveMap(scans,async(scan,index,hooks)=>{
      const parsed=await load(scan,0,hooks);
      accept(scan,0,parsed);
      if(parsed.lastPage!==null){
        scan.lastPage=0;
        queuePages(scan,parsed.lastPage);
        return;
      }
      // ページ数が分からない一覧だけは、終わりが見つかるまで1ページずつ読む。
      for(let page=1;!state.cancelled;page++){
        if(page>=MAX_PAGE)throw tooLong(scan.target);
        const next=await load(scan,page,hooks);
        if(!accept(scan,page,next)||(next.lastPage!==null&&page>=next.lastPage))return;
      }
    },report);
    if(state.cancelled)return;
    await adaptiveMap(rest,async({scan,page},index,hooks)=>{const parsed=await load(scan,page,hooks);accept(scan,page,parsed);queuePages(scan,parsed.lastPage??0);},report);
    // 取得が終わった順ではなく、カテゴリ・ページの順に並べる。
    for(const scan of scans)for(const rows of scan.pages)state.records.push(...rows);
  }
  function hasExplicitNoPlayMessage(doc){
    const detail=doc.querySelector("#mu_detail");
    return Boolean(detail?.querySelector("#title") && detail?.querySelector("#artist") && /プレーデータがありません[。．]?/.test(detail.textContent||""));
  }
  function parseDetail(doc){const result=new Map(),ids={LIGHT:'light',NORMAL:'normal',HYPER:'hyper',EX:'ex'};for(const [chart,id] of Object.entries(ids)){const section=doc.querySelector(`#${id}`);if(!section)continue;const tables=[...section.querySelectorAll('table')];if(tables.length<2)continue;const versionTable=tables.find(table=>/VERSION/i.test(table.previousElementSibling?.textContent||''))||tables[1],versionRow=versionTable?.querySelector('tr.score td.play_value')?.closest('tr'),counts={play:0,clear:0,full_combo:0,perfect:0};let hasPlayCount=false;for(const tr of versionTable?.querySelectorAll('tr')||[]){const label=clean(tr.querySelector('th,td')?.textContent).replace(/[ 　]/g,''),value=number(tr.querySelector('td.play_value')?.textContent||tr.lastElementChild?.textContent);if(/PERFECT回数/i.test(label))counts.perfect=value;else if(/FULLCOMBO回数/i.test(label))counts.full_combo=value;else if(/クリア回数/.test(label))counts.clear=value;else if(/プレー回数/.test(label)){counts.play=value;hasPlayCount=true;}}if(!versionRow||!hasPlayCount)continue;const current_clear_status=counts.perfect>0?'perfect':counts.full_combo>0?'full_combo':counts.clear>0?'clear':counts.play===0?'unplayed':'failed';result.set(chart,{version_score:number(versionRow.querySelector('td.play_value')?.textContent),current_clear_status,version_counts:counts});}return result;}
  async function adaptiveMap(items,worker,onDone,onRetry){
    let cursor=0,active=0,done=0,lastYield=performance.now();
    let ewma=0,cleanSuccesses=0,settled=false;
    const clampLimit=value=>Math.max(PARALLEL_MIN,Math.min(PARALLEL_MAX,value));
    const hooks={
      retry(info){
        if(!state.failed)onRetry?.(info,done,items.length,parallelLimit);
        const status=info.status;
        if(status===0||status===429||status>=500){
          parallelLimit=clampLimit(Math.floor(parallelLimit/2));
          cleanSuccesses=0;
        }
      },
      success({elapsed,attempt}){
        ewma=ewma?ewma*.75+elapsed*.25:elapsed;
        if(attempt===0&&elapsed<1800)cleanSuccesses++;else cleanSuccesses=0;
        if(ewma>4200&&parallelLimit>PARALLEL_MIN){
          parallelLimit=clampLimit(parallelLimit-1);
          cleanSuccesses=0;
        }else if(cleanSuccesses>=8&&parallelLimit<PARALLEL_MAX){
          parallelLimit=clampLimit(parallelLimit+1);
          cleanSuccesses=0;
        }
      }
    };
    return await new Promise((resolve,reject)=>{
      const finish=()=>{if(!settled){settled=true;resolve();}};
      const fail=error=>{if(!settled){settled=true;state.failed=true;state.cancelled=true;reject(error);}};
      const pump=()=>{
        if(settled)return;
        if((state.cancelled||cursor>=items.length)&&active===0){finish();return;}
        while(!state.cancelled&&active<parallelLimit&&cursor<items.length){
          const index=cursor++,item=items[index];
          active++;
          (async()=>{
            try{
              await worker(item,index,hooks);
              done++;
              if(!state.failed)onDone?.(done,items.length,parallelLimit,ewma);
              if(performance.now()-lastYield>50){lastYield=performance.now();await yieldUi();}
              if(MOBILE_LIKE&&done%40===0)await sleep(120);
            }catch(error){
              fail(error);
              return;
            }finally{
              active--;
            }
            pump();
          })();
        }
      };
      pump();
    });
  }
  function toBase64(bytes){let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary);}

  try{
    const scope=await chooseScope();if(!scope)return;
    // レベル帯・バージョンのどちらで同期しても、公式ステータス画面からポップンクラスを同時取得する。
    const popnClassRequest=fetchPopnClass().catch(error=>{console.warn('公式ポップンクラスの取得を省略しました',error);return null;});
    let targets;
    if(scope.mode==='level')targets=Array.from({length:scope.max-scope.min+1},(_,i)=>({kind:'level',lv:scope.min+i,version:-1,bemani:0,label:`Lv.${scope.min+i}`}));
    else if(scope.value==='BEMANI')targets=Array.from({length:10},(_,i)=>({kind:'filter',version:-1,bemani:i+1,label:`BEMANI ${i+1}`}));
    else targets=[{kind:'filter',version:Number(scope.value),bemani:0,label:VERSION_OPTIONS.find(([,value])=>value===scope.value)?.[0]||`version=${scope.value}`}];

    box.innerHTML='<b>ポップン スコア同期</b><div data-status>一覧を取得中…</div><progress value="0" style="width:100%"></progress><button data-cancel style="margin-top:8px">中止</button>';
    const status=box.querySelector('[data-status]'),progress=box.querySelector('progress'),cancel=box.querySelector('[data-cancel]');
    cancel.onclick=()=>{state.cancelled=true;cancel.disabled=true;};
    progress.max=Math.max(1,targets.length);
    await scanTargets(targets,(count,total)=>{progress.max=total;progress.value=count;if(!state.failed)status.textContent=`一覧 ${count}/${total}ページ・プレー済み${state.played}譜面`;});
    if(state.cancelled)throw new Error('中止しました。');

    const base=[...new Map(state.records.map(r=>[`${r.master_key}|${r.chart}`,r])).values()];
    const detailGroupMap=new Map();
    for(const row of base){const url=new URL(row.detail_url);url.hash='';const no=url.searchParams.get('no'),detailKey=no?`${url.pathname}?no=${no}`:url.href;let group=detailGroupMap.get(detailKey);if(!group){group={url:url.href,rows:[]};detailGroupMap.set(detailKey,group);}group.rows.push(row);}
    const allDetailGroups=[...detailGroupMap.values()];
    // 一覧でプレー済みと判定できた譜面だけ詳細ページを確認する。
    // 歴代プレー済み・今作未プレーの譜面は、歴代記録を保持するため対象に残す。
    const detailGroups=allDetailGroups;
    progress.max=Math.max(1,detailGroups.length);progress.value=0;
    status.textContent=`プレー済み${base.length}譜面を確認・詳細取得 ${detailGroups.length}曲`;
    await adaptiveMap(detailGroups,async(group,index,hooks)=>{
      let values;
      try{
        const doc=await getDoc(group.url,'曲詳細',3,hooks);
        // The official detail page explicitly states that this song has no current-play data.
        // Its historical medal/score from the list must still be transmitted unchanged.
        values=hasExplicitNoPlayMessage(doc)
          ? new Map(group.rows.map(row=>[row.chart,{version_score:0,current_clear_status:'unplayed'}]))
          : parseDetail(doc);
      }
      catch(error){throw new Error(`曲詳細取得失敗（${group.rows[0]?.title||'曲名不明'}）：${error?.message||error}`);}
      for(const row of group.rows){
        const value=values.get(row.chart);
        // A missing chart section is a parse failure, never a FAILED play.
        if(!value)throw new Error(`曲詳細から${row.chart}の今作データを取得できませんでした: ${row.title}`);
        row.version_score=value.version_score;
        row.current_clear_status=value.current_clear_status;
      }
      values.clear();
    },(count,total,parallel)=>{progress.value=count;if(!state.failed)status.textContent=`曲詳細 ${count}/${total}曲・今作スコアを取得中（${parallel}並列）`;},(info,done,total,parallel)=>{
      const reason=info.reason==='timeout'?'応答待ちを打ち切って再試行':info.status===429?'アクセス集中のため待機・再試行':'通信エラーを再試行';
      if(!state.failed)status.textContent=`曲詳細 ${done}/${total}曲・${reason}（${parallel}並列）`;
    });
    if(state.cancelled)throw new Error('中止しました。');
    const rows=base.map(row=>({...row,version_score:Number(row.version_score)||0,current_clear_status:row.current_clear_status||'failed'}))
      .filter(row=>Number(row.score)>0||row.medal_code!=='none'||row.rank_code!=='none'||Number(row.version_score)>0||row.current_clear_status!=='unplayed')
      .map(({detail_url,...row})=>row);
    status.textContent=`${rows.length}譜面・ポップンクラスを確認中…`;
    await yieldUi();
    const popn_class=await popnClassRequest;
    const raw=new TextEncoder().encode(JSON.stringify({type:'POPN_SCORE_SYNC',version:5,source_url:location.origin+SOURCE_PATH,popn_class,records:rows}));
    await yieldUi();
    const compressed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    status.textContent=`取得完了：${rows.length}譜面${popn_class===null?"":"・ポップンクラス "+popn_class.toFixed(2)}。サイトへ戻ります…`;
    location.href=RETURN_URL+'#popn-sync-gzip='+encodeURIComponent(toBase64(compressed));
  }catch(e){state.failed=true;state.cancelled=true;const status=box.querySelector('[data-status]');if(status)status.textContent=`同期を中止しました（取得済みデータは送信されていません）。エラー：${e?.message||e}`;const cancel=box.querySelector('[data-cancel]');if(cancel){cancel.textContent='閉じる';cancel.disabled=false;cancel.onclick=()=>box.remove();}console.error(e);window.__POPN_SCORE_SYNC_RUNNING__=false;}
})();
