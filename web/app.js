(function(){
  'use strict';
  const C=CNCore,DATA=JSON.parse(document.getElementById('conference-data').textContent),CONF=DATA.conference;
  const $=s=>document.querySelector(s),esc=C.escape,KEY='cn.state.'+CONF.id,DRAFT='cn.drafts.'+CONF.id;
  const talkMap=new Map(DATA.talks.map(t=>[t.id,t])),sessionMap=new Map(DATA.sessions.map(s=>[s.id,s])),roomMap=new Map(DATA.rooms.map(r=>[r.id,r]));
  const TAGS=['','目的','手法','結果・議論','Q&A','疑問','アイデア','要フォロー'];
  const DEFAULT_PROMPTS={prep:'次は {{演題番号}}「{{演題名}}」を聴きます。\n日時：{{日時}}\n会場：{{会場}}\n著者：{{著者一覧}}\n出典：{{要旨ページ}}\n自分の関心：{{研究関心}}\n\n以下の要旨を基に3分で予習できるよう、①背景、②課題、③手法、④結果、⑤自分の関心との接点、⑥聴講時に注目する点、⑦質問候補2つを整理してください。要旨にない内容は推測と明記してください。\n\n{{要旨本文}}\n\n注目ポイント：{{注目ポイント}}\n質問案：{{質問案}}',post:'以下の講演メモを①要点、②新規性、③自分の関心との接点、④次の行動、⑤質問、⑥調べる文献に整理してください。メモにない事実は補わないでください。\n\n{{演題番号}} {{演題名}}\n{{ラフメモ}}',day:'{{日付}}の学会メモを、重要な発見、アイデア、話した人、要フォロー、翌日の予定に整理してください。\n\n{{メモ}}',final:'以下の学会メモから重要な発見、研究・仕事への応用、フォローアップ、7日以内の行動を整理してください。メモにない事実は補わないでください。\n\n{{全メモ}}'};
  let storageError='',saved;
  try{saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved)C.validateState(saved,CONF.id)}catch(e){storageError='端末内データを読み込めません。保存JSONから取り込んでください';saved=null}
  let localActor;try{localActor=localStorage.getItem('cn.actor')||C.uid();localStorage.setItem('cn.actor',localActor)}catch(e){localActor=C.uid()}
  const actor=localActor+'.'+C.uid(),engine=C.engine(saved||C.newState(CONF.id),actor);
  // AI artifacts never become user selections implicitly. Keep saved user state.
  const ANALYSIS=DATA.analysis||{},INTEREST=ANALYSIS.interest||{};
  const recMap=new Map((ANALYSIS.recommendations?.items||[]).map(r=>[r.presentationId,r]));
  function recommendation(t){return recMap.get(t.id)||(t.recommendation?{recommended:!!t.recommendation.attention,scores:t.recommendation.scores}:null)}
  function baseline(t,k){return recMap.get(t.id)?.[k]??t[k]??''}
  const planItems=ANALYSIS.schedule?.items||[];

  let view='talks',day=CONF.dates[0],bookmark='all',session='',query='',openId='',forcedId='',limit=60,editing=null,pdfURL='',toastTimer,searchTimer;
  let noteCache=null;
  function allNotes(){return noteCache||(noteCache=C.liveNotes(engine.state))}
  let drafts={};try{drafts=JSON.parse(localStorage.getItem(DRAFT)||'{}')||{}}catch(e){}
  let folder=null,remembered=null,busy=false,dirty=true,folderTimer=null,epoch=0,seen=new Map(),syncError='',lastSaved='',lastRead='',pendingRead=false;
  const selfName='cn-state.'+CONF.id+'.'+actor+'.json',MAX_BYTES=20*1024*1024;
  const textIndex=new Map(DATA.talks.map(t=>[t.id,[t.id,t.title,...t.authors.map(a=>a.name+' '+a.affiliation)].join(' ').toLowerCase()]));
  function toast(s){$('#toast').textContent=s;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,4200)}
  function get(k,id,f=''){return engine.get(k,id,f)}
  function flag(k,id){return get(k,id,false)}
  function localSave(){noteCache=null;try{localStorage.setItem(KEY,JSON.stringify(engine.state));storageError=''}catch(e){storageError='端末内保存に失敗。JSONを書き出してください'}dirty=true;scheduleSave();status()}
  function saveDrafts(){try{localStorage.setItem(DRAFT,JSON.stringify(drafts))}catch(e){toast('入力途中を保存できません。本文をコピーして退避してください')}}
  function update(k,id,v){engine.set(k,id,v);localSave()}
  function now(){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:CONF.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return {date:parts.year+'-'+parts.month+'-'+parts.day,time:parts.hour+':'+parts.minute,minute:Number(parts.hour)*60+Number(parts.minute)}}
  function start(t){return get('start',t.id,t.start)}
  function end(t){return get('end',t.id,t.end||'')}
  function range(t){return start(t)+'–'+(end(t)||'未確認')}
  function room(t){return roomMap.get(t.roomId)?.label||t.roomId}
  function current(t,n=now()){return t.date===n.date&&C.minute(start(t))<=n.minute&&C.minute(end(t))!==null&&n.minute<C.minute(end(t))}
  function sortTalks(a,b){return a.date.localeCompare(b.date)||(C.minute(start(a))??1440)-(C.minute(start(b))??1440)||a.id.localeCompare(b.id)}
  function noteList(id){return allNotes().filter(n=>n.kind==='talk'&&n.talkId===id)}
  function match(t,kind=bookmark){return kind==='all'||kind==='recommended'&&recommendation(t)?.recommended||kind==='attention'&&flag('attention',t.id)||kind==='planned'&&flag('planned',t.id)||kind==='either'&&(flag('planned',t.id)||flag('attention',t.id))||kind==='done'&&flag('done',t.id)||kind==='missed'&&flag('missed',t.id)||kind==='notes'&&noteList(t.id).length>0}
  function button(action,label,id='',extra=''){return '<button data-action="'+action+'" data-id="'+esc(id)+'" '+extra+'>'+label+'</button>'}
  function flags(t){return '<div class="actions">'+['attention','planned','done','missed'].map(k=>button('flag',({attention:'★ 注目',planned:'✓ 聴講予定',done:'聴講済み',missed:'見送り'})[k],t.id,'data-kind="'+k+'" aria-pressed="'+!!flag(k,t.id)+'"')).join('')+'</div>'}
  function pdfLink(page,label){return page?'<a href="#" data-action="pdf" data-page="'+Number(page)+'">'+esc(label||'PDF p.'+page)+'</a>':''}
  function showDialog(title,html){$('#dialogTitle').textContent=title;$('#dialogBody').innerHTML=html;if(!$('#dialog').open)$('#dialog').showModal();growAll()}
  function grow(el){if(el?.tagName==='TEXTAREA'){el.style.height='auto';el.style.height=Math.max(el.scrollHeight,170)+'px'}}
  function growAll(){document.querySelectorAll('textarea').forEach(grow)}
  function status(){const s=storageError||syncError||(folder?(busy?'フォルダ処理中':dirty?'フォルダ保存待ち':'フォルダ保存済み'):'端末内保存 / JSONで受け渡し');$('#status').textContent=s;if(view==='sync'){const el=$('#syncStatus');if(el)el.textContent=s+'\n保存 '+(lastSaved||'未保存')+' / 読み込み '+(lastRead||'未確認')+(pendingRead?'\n入力が終わってから別端末の変更を取り込みます':'')}}
  function navSize(){document.documentElement.style.setProperty('--navh',Math.ceil($('nav').getBoundingClientRect().height+15)+'px');document.body.style.paddingBottom=(Math.ceil($('#clockbar').getBoundingClientRect().height)+30)+'px'}
  function renderFilters(){
    $('#filters').hidden=!['talks','schedule'].includes(view);
    $('#date').innerHTML=CONF.dates.map(d=>'<option '+(day===d?'selected':'')+'>'+d+'</option>').join('');
    $('#bookmark').value=view==='schedule'?'planned':bookmark;$('#bookmark').disabled=view==='schedule';
    $('#session').innerHTML='<option value="">この日のすべての枠</option>'+DATA.sessions.filter(s=>s.date===day).map(s=>'<option value="'+esc(s.id)+'" '+(session===s.id?'selected':'')+'>'+esc(s.start+' '+s.roomId+' '+s.title)+'</option>').join('');
  }
  function render(){
    document.querySelectorAll('nav [data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));renderFilters();
    if(view==='talks'||view==='schedule')renderTalks();else if(view==='free')renderFree();else if(view==='ai')renderAI();else renderSync();
    growAll();status();navSize();
  }
  function renderTalks(){
    const kind=view==='schedule'?'planned':bookmark;
    let rows=DATA.talks.filter(t=>t.date===day&&(!session||t.sessionId===session)&&match(t,kind)&&(!query||textIndex.get(t.id).includes(query))).sort(sortTalks);
    if(forcedId&&!rows.some(t=>t.id===forcedId)){const t=talkMap.get(forcedId);if(t)rows.push(t);rows.sort(sortTalks)}
    const all=rows.slice(),shown=rows.slice(0,limit),notesByTalk=new Map(allNotes().filter(n=>n.kind==='talk').map(n=>[n.talkId,true]));
    $('#filterSummary').textContent=(session?'この枠の全演題 · ':'')+rows.length+'件'+(session?'（枠の絞り込み中）':'');
    let html=ANALYSIS.preview?'<div class="warning">プレビュー：関心・候補・予定の確認が完了していません。予定は未確定です。</div>':'';html+=session?button('clear-session','枠の絞り込みを解除'):'';if(view==='schedule'&&planItems.length)html+='<details><summary>AIの聴講予定案（自分の聴講予定とは別）</summary>'+planItems.map(p=>{const talk=talkMap.get(p.presentationId);return '<div>'+esc(p.kind==='talk'?(talk?.date+' '+(p.start||talk?.start)+'–'+(p.end||talk?.end)+' '+(talk?.title||p.presentationId)):(p.date+' '+p.start+'–'+p.end+' '+(p.title||'固定予定')))+'</div>'}).join('')+button('adopt-plan','この案を聴講予定に追加')+'</details>';
    if((INTEREST.goals||CONF.goals)?.length)html+='<details class="goals"><summary>今回の目標</summary>'+(INTEREST.goals||CONF.goals).map((g,i)=>'<label>'+esc(g)+' <input class="inline-field" type="number" min="0" data-goal="'+i+'" value="'+esc(get('goal',String(i),'0'))+'" aria-label="目標の進捗"></label>').join('')+'</details>';
    let previous=null;
    for(const t of shown){
      if(view==='schedule'&&previous&&previous.roomId!==t.roomId){const before=C.minute(end(previous)),after=C.minute(start(t)),gap=before===null||after===null?NaN:after-before;html+='<div class="transfer">会場移動　'+esc(room(previous))+' → '+esc(room(t))+(Number.isFinite(gap)?' / '+(gap>=0?'空き '+gap+'分':'時刻重複'):'')+' '+button('maps','会場図',t.roomId)+'</div>'}
      const collisions=view==='schedule'?all.filter(x=>x.id!==t.id&&C.overlaps(t,x,engine)>0):[];
      html+='<article class="card" data-talk="'+esc(t.id)+'"><div class="talk-heading"><div><div class="time">'+esc(range(t))+'</div><div class="meta">'+esc(room(t))+'</div><div class="code">'+esc(t.id)+'</div></div><div><button class="open-talk" data-action="open" data-id="'+esc(t.id)+'" aria-expanded="'+(openId===t.id)+'">'+esc(t.title)+'</button><div class="meta">'+esc(t.authors.map(a=>(a.presenting?'○':'')+a.name+(a.affiliation?'（'+a.affiliation+'）':'')).join('、'))+'</div><div>'+['attention','planned','done','missed'].filter(k=>flag(k,t.id)).map(k=>'<span class="badge">'+({attention:'★ 注目',planned:'✓ 聴講予定',done:'聴講済み',missed:'見送り'})[k]+'</span>').join('')+(recommendation(t)?.recommended?'<span class="badge">AIおすすめ</span>':'')+(notesByTalk.has(t.id)?'<span class="badge">メモあり</span>':'')+'<span class="badge">優先度 '+esc(get('tier',t.id,baseline(t,'tier')||'B'))+'</span>'+(t.recommendation?.scores?'<span class="badge" title="'+esc(Object.entries(t.recommendation.scores).map(([k,v])=>k+' '+v+'/5').join(' / '))+'">関心スコア '+Object.values(t.recommendation.scores).reduce((a,b)=>a+b,0)+'/'+(Object.keys(t.recommendation.scores).length*5)+'</span>':'')+'</div></div></div>';
      if(collisions.length)html+='<div class="warning">重複：'+collisions.map(x=>esc(x.id)+' '+C.overlaps(t,x,engine)+'分').join(' / ')+'</div>';
      if(t.source?.status!=='verified')html+='<div class="warning">要確認：原本と照合してください（'+esc(t.source?.status||'出典未確認')+'）</div>';
      if(openId===t.id)html+=panel(t);html+='</article>';previous=t;
    }
    if(!rows.length)html+='<div class="empty">条件に合う演題はありません</div>';
    if(rows.length>limit)html+=button('more','さらに60件表示');$('#content').innerHTML=html;
  }
  function panel(t){
    const title=get('focus',t.id,baseline(t,'focus')),q=get('question',t.id,baseline(t,'question'));
    const rec=recMap.get(t.id);const reasons=rec?.reasons?'<div class="meta">AI推薦理由：'+esc(Object.entries(rec.reasons).filter(([,v])=>v).map(([k,v])=>({direct:'直接関連',method:'方法論',career:'キャリア'})[k]+': '+v).join(' / '))+'</div>':'';
    return flags(t)+reasons+'<div class="actions">'+pdfLink(t.source?.pdfPage,'要旨PDF p.'+t.source?.pdfPage)+(t.source?.printedPage?' / 冊子 '+esc(t.source.printedPage):'')+button('session','このセッションの全演題',t.id)+button('maps','会場図',t.roomId)+'</div><div class="actions">'+button('edit-time','開始・終了時刻を編集',t.id)+'<label>優先度 <select data-tier="'+esc(t.id)+'">'+['S','A','B','C'].map(k=>'<option '+(get('tier',t.id,baseline(t,'tier')||'B')===k?'selected':'')+'>'+k+'</option>').join('')+'</select></label></div><div class="field-body"><b>注目ポイント</b> '+button('edit-focus','編集',t.id)+'<div class="focus">'+esc(title||'未入力')+'</div></div><div class="field-body"><b>質問案</b> '+button('edit-question','編集',t.id)+'<div class="focus">'+esc(q||'未入力')+'</div></div><details><summary>要旨全文を開く / 閉じる</summary><p class="abstract">'+esc(t.abstract||'本文未収録。原本PDFを確認してください。')+'</p></details><div class="actions">'+button('prep','3分予習をコピー',t.id)+button('post','発表後整理をコピー',t.id)+'</div><div>'+noteList(t.id).map(noteHTML).join('')+'</div>'+noteForm(t.id);
  }
  function noteHTML(n){return '<div class="note '+(n.conflict?'conflict':'')+'">'+(n.conflict?'<span class="badge">競合版・内容を確認</span>':'')+(n.tag?'<span class="badge">'+esc(n.tag)+'</span>':'')+(n.kind==='free'?'<div class="free-title">'+esc(n.title||'無題')+'</div><div class="meta">'+esc(n.date)+'</div>':'')+'<div>'+esc(n.text)+'</div><div class="actions">'+button('edit-note','編集',n.id)+button('delete-note','削除',n.id)+'</div></div>'}
  function tagOptions(value){const tags=TAGS.includes(value)?TAGS:[...TAGS,value];return tags.map(t=>'<option value="'+esc(t)+'" '+(t===value?'selected':'')+'>'+esc(t||'タグなし')+'</option>').join('')}
  function noteForm(id){const draft=drafts[id]||{};return '<form data-form="new-note" data-id="'+esc(id)+'"><label>聴きながらのメモ <select name="tag">'+tagOptions(draft.tag||'')+'</select></label><textarea name="text" placeholder="タグなしでそのまま書けます">'+esc(draft.text||'')+'</textarea><button class="primary">メモを追加</button></form>'}
  function renderFree(){const d=drafts.free||{};$('#content').innerHTML='<h2>自由メモ</h2><form data-form="free"><label>タイトル<input name="title" value="'+esc(d.title||'')+'"></label><label>日付<select name="date">'+CONF.dates.map(x=>'<option '+((d.date||day)===x?'selected':'')+'>'+x+'</option>').join('')+'</select></label><label>タグ<select name="tag">'+tagOptions(d.tag||'')+'</select></label><textarea name="text" placeholder="演題に紐づかないメモ">'+esc(d.text||'')+'</textarea><button class="primary">自由メモを保存</button></form>'+allNotes().filter(n=>n.kind==='free').map(noteHTML).join('')}
  function prompt(k){return get('prompt',k,DEFAULT_PROMPTS[k])}
  function renderAI(){
    $('#content').innerHTML='<h2>AI連携</h2><p>編集した文面が各演題のコピーボタンに反映されます。「デフォルトに設定」で戻り先を保存できます。</p>'+Object.entries({prep:'3分予習',post:'発表後整理',day:'日報',final:'学会後整理'}).map(([k,label])=>'<article class="card"><h3>'+label+'</h3><textarea data-prompt="'+k+'">'+esc(prompt(k))+'</textarea><div class="actions">'+button('prompt-default','デフォルトに設定',k)+button('prompt-reset','デフォルトに戻す',k)+button('prompt-copy','コピー',k)+'</div></article>').join('')+'<details><summary>差し込みタグ</summary><p>{{演題番号}} {{演題名}} {{日時}} {{会場}} {{著者一覧}} {{研究関心}} {{要旨ページ}} {{要旨本文}} {{注目ポイント}} {{質問案}} {{ラフメモ}} / 日報：{{日付}} {{メモ}} / 学会後：{{全メモ}}</p></details>';
  }
  function values(t){return {'演題番号':t.id,'演題名':t.title,'日時':t.date+' '+range(t),'会場':room(t),'著者一覧':t.authors.map(a=>(a.presenting?'○':'')+a.name+(a.affiliation?'（'+a.affiliation+'）':'')).join('、'),'研究関心':INTEREST.profile||CONF.profile||'','要旨ページ':t.source?.pdfPage?'PDF p.'+t.source.pdfPage:'未確認','要旨本文':t.abstract||'本文未収録','注目ポイント':get('focus',t.id,baseline(t,'focus')),'質問案':get('question',t.id,baseline(t,'question')),'ラフメモ':noteList(t.id).map(n=>(n.tag?'['+n.tag+'] ':'')+n.text).join('\n\n')}}
  async function copy(text){try{await navigator.clipboard.writeText(text)}catch(e){const ta=document.createElement('textarea');ta.value=text;document.body.append(ta);ta.select();if(!document.execCommand('copy')){ta.remove();toast('コピーできません。JSONまたはMarkdownで保存してください');return}ta.remove()}toast('コピーしました')}
  function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)}
  function payload(){return {exportedAt:new Date().toISOString(),state:engine.state}}
  async function exportJSON(share=false){const text=JSON.stringify(payload(),null,2),name='cn-state.'+CONF.id+'.mobile-'+C.uid()+'.json';
    if(share&&typeof File!=='undefined'&&navigator.canShare){const file=new File([text],name,{type:'application/json'});if(navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:'学会メモJSON'});return}catch(e){if(e.name==='AbortError')return}}}
    download(name,text,'application/json');toast('JSONを保存しました。OneDriveの受け渡しフォルダへ移動してください');
  }
  function editingActive(){return !!editing||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)}
  async function readJSON(file){if(file.size>MAX_BYTES)throw Error('JSONは20MB以内にしてください');const raw=await file.text(),p=JSON.parse(raw);C.validateState(p.state||p,CONF.id);return {p,raw}}
  async function importJSON(files){if(editing){toast('編集中の内容を保存・キャンセルしてから取り込んでください');return}let good=0,changed=0;const errors=[];
    for(const f of files)try{const {p}=await readJSON(f);changed+=engine.merge(p);good++}catch(e){errors.push(f.name+'：'+e.message)}
    localSave();render();alert(good+'件を取り込み、'+changed+'件の操作を反映しました。'+(errors.length?'\n'+errors.join('\n'):''));
  }
  function showSession(id){const t=talkMap.get(id),s=sessionMap.get(t.sessionId);showDialog(s.title+' / '+s.date+' '+s.start+'–'+(s.end||'未確認'),'<p>'+esc(room(t))+' '+pdfLink(s.source?.pdfPage,'公式プログラムPDF')+'</p>'+button('scope','この枠の全演題',s.id)+DATA.talks.filter(x=>x.sessionId===s.id).sort(sortTalks).map(x=>'<div class="session-row '+(current(x)?'current':'')+'">'+esc(range(x))+' '+button('session-talk',esc(x.id+' '+x.title),x.id)+'</div>').join(''))}
  function showAssets(roomId=''){const r=roomMap.get(roomId);let list=DATA.assets||[];if(r?.mapId)list=[...list.filter(a=>a.id===r.mapId),...list.filter(a=>a.id!==r.mapId)];showDialog('会場図・タイムテーブル',list.length?list.map(a=>'<details '+(r?.mapId===a.id?'open':'')+'><summary>'+esc(a.label)+'</summary>'+pdfLink(a.source?.pdfPage,'PDFで開く')+(a.image?'<p><img class="asset" loading="lazy" decoding="async" src="'+esc(a.image)+'" alt="'+esc(a.label)+'"></p>':'<p>画像未収録。原本PDFを確認してください。</p>')+'</details>').join(''):'<p>会場図・タイムテーブルは未収録です。</p>')}
  function openTalk(id){if(openId===id){openId='';render();return}const t=talkMap.get(id);if(!t)return;day=t.date;openId=id;forcedId=id;if(!['talks','schedule'].includes(view))view='talks';if(session&&session!==t.sessionId)session='';render();requestAnimationFrame(()=>document.querySelector('[data-talk="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'start',behavior:'smooth'}))}
  function showNow(){const n=now();showDialog('進行中・次の発表 / '+n.date+' '+n.time,'<div class="tools"><select id="nowBookmark"><option value="all">全演題</option><option value="recommended">AIおすすめ</option><option value="attention">注目</option><option value="planned">聴講予定</option><option value="either">注目 または 聴講予定</option></select><select id="nowRoom"><option value="">全会場</option>'+DATA.rooms.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.label)+'</option>').join('')+'</select>'+button('now-refresh','更新')+'</div><div id="nowRows"></div>');renderNow()}
  function renderNow(){const n=now(),k=$('#nowBookmark').value,r=$('#nowRoom').value;let rows=DATA.talks.filter(t=>t.date===n.date&&(!r||t.roomId===r)&&match(t,k)&&current(t,n));let label='進行中';if(!rows.length){label='今後の発表';rows=DATA.talks.filter(t=>t.date===n.date&&(!r||t.roomId===r)&&match(t,k)&&C.minute(start(t))>=n.minute).sort(sortTalks).slice(0,25)}$('#nowRows').innerHTML='<h3>'+label+'</h3>'+(rows.length?rows.map(t=>'<div class="session-row">'+esc(range(t)+' '+room(t))+' '+button('now-open',esc(t.id+' '+t.title),t.id)+button('session','このセッション',t.id)+'</div>').join(''):'<p>条件に合う発表はありません。学会日程：'+esc(CONF.dates.join('、'))+'</p>')}
  function showEdit(type,id){editing={type,id};let html='';const t=talkMap.get(id),n=engine.state.operations[id];
    if(type==='time')html='<div class="form-grid"><label>開始<input name="start" type="time" required value="'+esc(start(t))+'"></label><label>終了（未確認なら空欄）<input name="end" type="time" value="'+esc(end(t))+'"></label></div>';
    else if(type==='note')html=(n.kind==='free'?'<label>タイトル<input name="title" value="'+esc(n.title)+'"></label>':'')+'<label>タグ<select name="tag">'+tagOptions(n.tag)+'</select></label><textarea name="text" required>'+esc(n.text)+'</textarea>';
    else html='<textarea name="text">'+esc(get(type,id,baseline(t,type)))+'</textarea>';
    const draftKey='edit:'+type+':'+id;const draft=drafts[draftKey];
    showDialog(({time:'発表時刻',note:'コメント・タグ',focus:'注目ポイント',question:'質問案'})[type]+'を編集','<form data-form="edit">'+html+'<div class="actions"><button class="primary">保存</button>'+button('cancel-edit','キャンセル')+'</div></form>');
    if(draft)for(const [key,val] of Object.entries(draft)){const input=$('#dialogBody').querySelector('[name="'+key+'"]');if(input)input.value=val}growAll();
  }
  function renderSync(){const compatible=typeof window.showDirectoryPicker==='function';$('#content').innerHTML='<h2>保存・受け渡し</h2><p>注目・聴講予定の追加と解除は、各演題への新しい操作を採用します。コメントの編集は履歴を保存し、同時編集で内容が分かれた場合は両方を残します。</p><article class="card"><h3>PC：OneDriveのローカルフォルダ</h3><p>Chrome／Edgeで、PCに同期済みのOneDriveフォルダを選び、読み書きを許可します。HTMLを開いている間に、保存後約1.5秒で書き込み、約10秒ごとに読み込みます。</p><div class="actions">'+button('connect',compatible?'フォルダを選択':'自動連携はこのブラウザでは利用できません','',''+(!compatible?'disabled':''))+(remembered&&!folder?button('resume','前回のフォルダへ再接続'):'')+button('cycle','今すぐ保存・読み込み','',folder?'':'disabled')+button('disconnect','連携を停止')+'</div><div id="syncStatus" class="focus"></div><p class="meta">フォルダ：'+esc(folder?.name||remembered?.name||'未選択')+'<br>保存先：'+esc(selfName)+'</p><p>フォルダ保存とOneDriveへの転送完了は別です。端末を切り替える前にOneDrive側の同期完了を確認してください。ページを閉じると連携は止まります。</p></article><article class="card"><h3>iPhone／iPad：JSONを手動で受け渡し</h3><p>OneDriveアプリにログインし、「ファイル」アプリでOneDriveを有効にします。入力可能なブラウザ環境でHTMLを開き、JSONを同じフォルダへ保存・取り込みします。ファイルアプリのHTMLプレビューでは入力できない場合があります。</p><div class="actions">'+button('share-json','JSONを共有・ファイルに保存')+button('json','JSONを書き出し')+'<label><input id="importJSON" type="file" multiple accept="application/json,.json">JSONを取り込み・マージ</label></div></article><p class="warning">PDF・要旨・作成したHTML・メモJSONは個人用です。公開リポジトリやGitHubのIssueへ貼り付けないでください。</p>'}
  async function accessDB(mode,value){if(typeof indexedDB==='undefined')return null;return new Promise(resolve=>{const req=indexedDB.open('conference-navigator-access',1);req.onupgradeneeded=()=>req.result.createObjectStore('folders');req.onerror=()=>resolve(null);req.onsuccess=()=>{const db=req.result;try{const tx=db.transaction('folders',mode==='get'?'readonly':'readwrite'),store=tx.objectStore('folders');let val=null;if(mode==='get'){const r=store.get(CONF.id);r.onsuccess=()=>val=r.result}else if(value)store.put(value,CONF.id);else store.delete(CONF.id);tx.oncomplete=()=>{db.close();resolve(val)};tx.onerror=tx.onabort=()=>{db.close();resolve(null)}}catch(e){db.close();resolve(null)}}})}
  async function beginFolder(handle){epoch++;folder=remembered=handle;seen.clear();dirty=true;syncError='';await accessDB('set',handle);await cycle(true);if(view==='sync')render()}
  function scheduleSave(){if(!folder)return;clearTimeout(folderTimer);folderTimer=setTimeout(()=>cycle(),1500)}
  async function connect(){try{await beginFolder(await window.showDirectoryPicker({mode:'readwrite',id:'conference-navigator'}))}catch(e){if(e.name!=='AbortError'){syncError='フォルダを接続できません：'+e.message;status()}}}
  async function disconnect(){epoch++;folder=remembered=null;clearTimeout(folderTimer);seen.clear();syncError='';await accessDB('set',null);render()}
  async function cycle(force=false){
    if(!folder||busy)return;const handle=folder,version=epoch;busy=true;syncError='';pendingRead=false;let changed=0;const errors=[];status();
    try{
      if(await handle.queryPermission({mode:'readwrite'})!=='granted'){remembered=handle;folder=null;throw Error('フォルダへのアクセス許可が必要です。再接続してください')}
      const entries=[];for await(const [name,file] of handle.entries())if(file.kind==='file'&&name.startsWith('cn-state.'+CONF.id+'.')&&name.endsWith('.json')&&name!==selfName)entries.push([name,file]);
      entries.sort((a,b)=>a[0].localeCompare(b[0]));
      for(const [name,file] of entries){if(version!==epoch)return;try{const rawFile=await file.getFile();if(rawFile.size>MAX_BYTES)throw Error('20MBを超えています');const raw=await rawFile.text();if(version!==epoch)return;if(seen.get(name)===raw)continue;if(editingActive()){pendingRead=true;continue}const p=JSON.parse(raw);changed+=engine.merge(p);seen.set(name,raw)}catch(e){errors.push(name+'：'+e.message)}}
      if(version!==epoch)return;lastRead=new Date().toLocaleTimeString();if(changed)localSave();
      if(dirty||force){const text=JSON.stringify(payload()),h=await handle.getFileHandle(selfName,{create:true});if(version!==epoch)return;const writer=await h.createWritable();try{await writer.write(text);if(version!==epoch){await writer.abort();return}await writer.close()}catch(e){try{await writer.abort()}catch(ignore){}throw e}dirty=JSON.stringify(payload().state)!==JSON.stringify(JSON.parse(text).state);lastSaved=new Date().toLocaleTimeString()}
      if(errors.length)syncError='読めないJSON：\n'+errors.join('\n');
    }catch(e){syncError=e.message;dirty=true}finally{busy=false;status();if(changed&&!editingActive())render();if(folder&&dirty&&!syncError)scheduleSave()}
  }
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-action]');if(!b)return;e.preventDefault();const a=b.dataset.action,id=b.dataset.id,t=talkMap.get(id);
    if(a==='adopt-plan'){
      if(planItems.some(p=>{const talk=talkMap.get(p.presentationId);return p.kind==='talk'&&talk&&((p.start&&p.start!==talk.start)||(p.end&&p.end!==talk.end))})){toast('途中入退室を含む案は一括採用に未対応です。案を確認して個別に登録してください');return}
      if(!confirm('AIの予定案を追加しますか？ 既に登録・解除した演題の状態は上書きしません。'))return;
      let added=0;for(const p of planItems)if(p.kind==='talk'&&talkMap.has(p.presentationId)&&!Object.hasOwn(engine.state.registers,'planned:'+p.presentationId)){engine.set('planned',p.presentationId,true);added++}
      localSave();render();toast(added+'件を追加しました。既存の予定・解除履歴は維持しました');
    }
    else if(a==='open')openTalk(id);
    else if(a==='flag'){const k=b.dataset.kind,v=!flag(k,id);update(k,id,v);if(v&&k==='done')update('missed',id,false);if(v&&k==='missed')update('done',id,false);render()}
    else if(a==='more'){limit+=60;render()}
    else if(a==='clear-session'){session='';render()}
    else if(a==='session')showSession(id);
    else if(a==='scope'){const s=sessionMap.get(id);day=s.date;session=s.id;bookmark='all';view='talks';query='';$('#search').value='';limit=60;forcedId='';$('#dialog').close();render()}
    else if(a==='session-talk'){const item=talkMap.get(id);day=item.date;session=item.sessionId;bookmark='all';view='talks';query='';$('#search').value='';$('#dialog').close();openId='';openTalk(id)}
    else if(a==='maps')showAssets(id);
    else if(a==='pdf'){const page=Number(b.dataset.page);if(pdfURL)window.open(pdfURL+'#page='+page,'_blank','noopener');else showDialog('原本PDFを開く','<p>PDFページ番号：'+page+'</p><p><a href="'+esc(CONF.pdfFilename)+'#page='+page+'" target="_blank" rel="noopener">同じフォルダのPDFを開く</a></p><label>または端末内のPDFを選択<input id="selectPDF" type="file" accept="application/pdf,.pdf" data-page="'+page+'"></label><p>ページ移動はPDFビューアによって対応が異なります。</p>')}
    else if(a==='edit-time')showEdit('time',id);
    else if(a==='edit-focus')showEdit('focus',id);
    else if(a==='edit-question')showEdit('question',id);
    else if(a==='edit-note')showEdit('note',id);
    else if(a==='delete-note'){const n=engine.state.operations[id];if(confirm('このメモを削除しますか？\n'+n.text)){engine.note({...n,deleted:true},[n.id]);localSave();render()}}
    else if(a==='close'||a==='cancel-edit'){if(editing)delete drafts['edit:'+editing.type+':'+editing.id];editing=null;saveDrafts();$('#dialog').close()}
    else if(a==='prep'||a==='post')copy(C.interpolate(prompt(a==='prep'?'prep':'post'),values(t)));
    else if(a==='prompt-default'){update('defaultPrompt',id,prompt(id));toast('現在の文面をデフォルトに設定しました')}
    else if(a==='prompt-reset'){update('prompt',id,get('defaultPrompt',id,DEFAULT_PROMPTS[id]));render()}
    else if(a==='prompt-copy'){const vals={'日付':day,'メモ':C.markdown(DATA,engine,day),'全メモ':C.markdown(DATA,engine)};copy(C.interpolate(prompt(id),vals))}
    else if(a==='markdown')download(CONF.id+'-notes.md',C.markdown(DATA,engine),'text/markdown;charset=utf-8');
    else if(a==='json')await exportJSON();else if(a==='share-json')await exportJSON(true);
    else if(a==='now')showNow();else if(a==='now-refresh')renderNow();else if(a==='now-open'){$('#dialog').close();openId='';openTalk(id)}
    else if(a==='connect')await connect();else if(a==='cycle')await cycle(true);else if(a==='disconnect')await disconnect();else if(a==='resume'){try{if(await remembered.requestPermission({mode:'readwrite'})==='granted')await beginFolder(remembered)}catch(err){toast(err.message)}}
  });
  document.addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;view=b.dataset.view;forcedId='';limit=60;render()});
  document.addEventListener('submit',e=>{
    const f=e.target;if(!f.dataset.form)return;e.preventDefault();const vals=Object.fromEntries(new FormData(f));
    if(['new-note','free'].includes(f.dataset.form)){if(!vals.text?.trim())return;const id=f.dataset.id;engine.note({kind:id?'talk':'free',talkId:id||'',date:id?talkMap.get(id).date:vals.date,title:vals.title||'',text:vals.text,tag:vals.tag});delete drafts[id||'free'];saveDrafts();localSave();render()}
    else if(f.dataset.form==='edit'&&editing){const {type,id}=editing;
      if(type==='time'){if(C.minute(vals.start)===null||(vals.end&&C.minute(vals.end)<=C.minute(vals.start))){toast('終了時刻は開始より後にしてください');return}update('start',id,vals.start);update('end',id,vals.end)}
      else if(type==='note'){const old=engine.state.operations[id];engine.note({...old,...vals,deleted:false},[old.id]);localSave()}
      else update(type,id,vals.text);
      delete drafts['edit:'+type+':'+id];saveDrafts();editing=null;$('#dialog').close();render();toast('更新しました');
    }
  });
  function captureDraft(target){const f=target.closest('form');if(!f)return;const vals=Object.fromEntries(new FormData(f));if(f.dataset.form==='edit'&&editing)drafts['edit:'+editing.type+':'+editing.id]=vals;else if(f.dataset.form==='new-note')drafts[f.dataset.id]=vals;else if(f.dataset.form==='free')drafts.free=vals;saveDrafts()}
  document.addEventListener('input',e=>{grow(e.target);captureDraft(e.target);if(e.target.id==='search'){query=e.target.value.trim().toLowerCase();clearTimeout(searchTimer);searchTimer=setTimeout(()=>{limit=60;renderTalks();growAll()},180)}if(e.target.dataset.prompt){update('prompt',e.target.dataset.prompt,e.target.value)}if(e.target.dataset.goal)update('goal',e.target.dataset.goal,e.target.value)});
  document.addEventListener('change',e=>{captureDraft(e.target);if(e.target.id==='date'){day=e.target.value;session='';openId='';forcedId='';limit=60;render()}else if(e.target.id==='bookmark'){bookmark=e.target.value;forcedId='';render()}else if(e.target.id==='session'){session=e.target.value;forcedId='';limit=60;render()}else if(e.target.dataset.tier){update('tier',e.target.dataset.tier,e.target.value);render()}else if(e.target.id==='importJSON'){importJSON([...e.target.files]);e.target.value=''}else if(e.target.id==='selectPDF'){const file=e.target.files[0];if(!file)return;if(pdfURL)URL.revokeObjectURL(pdfURL);pdfURL=URL.createObjectURL(file);const page=e.target.dataset.page;showDialog('原本PDF','<p><a href="'+esc(pdfURL)+'#page='+page+'" target="_blank" rel="noopener">選択したPDFの '+page+' ページを開く</a></p>')}else if(['nowRoom','nowBookmark'].includes(e.target.id))renderNow()});
  $('#dialog').addEventListener('cancel',()=>{editing=null});
  window.addEventListener('resize',navSize);
  window.addEventListener('beforeunload',e=>{if(folder&&(dirty||busy)){e.preventDefault();e.returnValue=''}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)cycle()});
  setInterval(()=>{const n=now();$('#clock').textContent=n.time;$('#clock').title=CONF.timezone+' / '+n.date},1000);
  setInterval(()=>{if(!document.hidden&&folder)cycle()},10000);
  $('#name').textContent=CONF.name;document.title=CONF.name+' · Conference Navigator';$('#subtitle').textContent=CONF.dates.join(' / ')+' · '+DATA.talks.length+'演題 · '+CONF.timezone;$('#clock').textContent=now().time;
  render();if(!saved)localSave();
  accessDB('get').then(async h=>{if(h&&!folder){remembered=h;if(await h.queryPermission({mode:'readwrite'})==='granted')await beginFolder(h);else if(view==='sync')render()}}).catch(()=>{});
})();
