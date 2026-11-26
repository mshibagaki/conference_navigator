(function(){
  'use strict';
  const C=CNCore,DATA=JSON.parse(document.getElementById('conference-data').textContent),CONF=DATA.conference;
  const $=s=>document.querySelector(s),esc=C.escape,KEY='cn.state.'+CONF.id,DRAFT='cn.drafts.'+CONF.id;
  const talkMap=new Map(DATA.talks.map(t=>[t.id,t])),sessionMap=new Map(DATA.sessions.map(s=>[s.id,s])),roomMap=new Map(DATA.rooms.map(r=>[r.id,r]));
  const TAGS=['','目的','手法','結果・議論','Q&A','疑問','アイデア','要フォロー'];
  // One note can hold several tagged sections: a line starting with 【見出し】 opens a section.
  // "#目的" style shorthand (and a few aliases) is normalized to 【目的】 when the note is saved.
  // Tag buttons: defaults plus user additions, stored as one line per tag in the existing prompt register.
  function tagList(){const v=get('prompt','noteTags','');const list=v?v.split('\n').map(x=>x.trim()).filter(Boolean):[];return list.length?[...new Set(list)]:TAGS.filter(Boolean)}
  function cleanTag(s){return String(s||'').replace(/[【】#＃\n]/g,'').trim().slice(0,20)}
  const TAG_ALIASES={Q:'Q&A',QA:'Q&A',質問:'Q&A',結果:'結果・議論',議論:'結果・議論',フォロー:'要フォロー',TODO:'要フォロー',todo:'要フォロー'};
  const DEFAULT_NOTE_TEMPLATE='【目的】\n\n【手法】\n\n【結果・議論】\n\n【疑問】\n';
  function sections(text){
    const parts=[],re=/^【([^】\n]{1,20})】[ \t　]*/gm;let last=0,tag='',m;
    const push=body=>{if(body.trim()||tag)parts.push({tag,body:body.trim()})};
    while((m=re.exec(text))){push(text.slice(last,m.index));tag=m[1];last=re.lastIndex}
    push(text.slice(last));return parts;
  }
  function normalizeNote(text){
    const t=String(text).replace(/^[#＃]([^\s#＃【】]+)[ \t　]*/gm,(m,k)=>{const tag=tagList().includes(k)?k:TAG_ALIASES[k];return tag?'【'+tag+'】':m});
    const parts=sections(t);if(!parts.some(p=>p.tag))return t;
    // Unused template headings are dropped so a half-filled template saves cleanly.
    return parts.filter(p=>p.body).map(p=>p.tag?'【'+p.tag+'】\n'+p.body:p.body).join('\n\n');
  }
  function abstractText(t){return String(t.abstract||'').replace(/[ \t　]{2,}/g,' ').replace(/\n[ \t]+/g,'\n').replace(/\n{3,}/g,'\n\n').trim()}
  function abstractDetails(t,label='要旨本文'){return '<details class="abstract-box"><summary>'+esc(label)+'</summary><p class="abstract">'+esc(abstractText(t)||'本文未収録。原本PDFを確認してください。')+'</p></details>'}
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
  const prepCards=ANALYSIS.recommendations?.preparationCards||[],prepMap=new Map(prepCards.map(p=>[p.presentationId,p]));
  const networking=ANALYSIS.recommendations?.networking||{};
  const PREP_LABELS={unread:'未読',overview:'概要確認',deep:'深掘り済み'};

  // Poster or oral from presentationType, or from a 'format' field on the talk or its session (both data styles exist).
  const POSTERS=new Set(DATA.talks.filter(t=>t.presentationType==='poster'||(!t.presentationType&&(t.format==='poster'||sessionMap.get(t.sessionId)?.format==='poster'))).map(t=>t.id));
  function ptypeOf(t){return t.presentationType||(POSTERS.has(t.id)?'poster':POSTERS.size?'oral':'')}
  const hasTypes=POSTERS.size>0&&DATA.talks.some(t=>ptypeOf(t)==='oral');
  const TOPICS=(ANALYSIS.topicMap?.topics||[]).filter(x=>x&&x.id&&Array.isArray(x.presentationIds)),topicById=new Map(TOPICS.map(x=>[x.id,x]));
  let topicId='',view='dashboard',prepScope='oral',prepDay='all',prepUnread=false,day=CONF.dates[0],ptype='all',order='time',bookmark='all',session='',query='',openId='',forcedId='',limit=60,editing=null,pdfURL='',toastTimer,searchTimer;
  let noteCache=null;
  function allNotes(){return noteCache||(noteCache=C.liveNotes(engine.state))}
  let drafts={};try{drafts=JSON.parse(localStorage.getItem(DRAFT)||'{}')||{}}catch(e){}
  let folder=null,remembered=null,busy=false,dirty=true,folderTimer=null,epoch=0,seen=new Map(),peers=new Map(),syncError='',lastSaved='',lastRead='',pendingRead=false;
  const selfName='cn-state.'+CONF.id+'.'+actor+'.json',MAX_BYTES=20*1024*1024;
  const normalizeSearch=text=>text.normalize('NFKC').toLowerCase();
  const searchTerms=text=>normalizeSearch(text).trim().split(/\s+/).filter(Boolean);
  const matchesSearch=(text,terms)=>terms.every(term=>text.includes(term));
  const textIndex=new Map(DATA.talks.map(t=>[t.id,normalizeSearch([
    t.id,t.title,t.titleJa,t.kind==='lunch'?'ランチョンセミナー luncheon seminar lunch':'',
    ...(t.keywords||[]),...t.authors.map(a=>[a.name,a.affiliation].join(' '))
  ].join(' '))]));
  function toast(s){$('#toast').textContent=s;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,4200)}
  function get(k,id,f=''){return engine.get(k,id,f)}
  function flag(k,id){return get(k,id,false)}
  function localSave(){noteCache=null;pickCache=null;try{localStorage.setItem(KEY,JSON.stringify(engine.state));storageError=''}catch(e){storageError='端末内保存に失敗。JSONを書き出してください'}dirty=true;scheduleSave();status();if(booted&&!persistAsked)requestPersist()}
  function saveDrafts(){try{localStorage.setItem(DRAFT,JSON.stringify(drafts))}catch(e){toast('入力途中を保存できません。本文をコピーして退避してください')}}
  function update(k,id,v){engine.set(k,id,v);localSave()}
  // day may be 'all'.
  function onDay(t){return day==='all'||t.date===day}
  function now(){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:CONF.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return {date:parts.year+'-'+parts.month+'-'+parts.day,time:parts.hour+':'+parts.minute,minute:Number(parts.hour)*60+Number(parts.minute)}}
  function start(t){return get('start',t.id,t.start)}
  function end(t){return get('end',t.id,t.end||'')}
  function range(t){if(t.source?.timeScope==='session_start_only'&&!engine.state.registers['start:'+t.id]&&!engine.state.registers['end:'+t.id]){const s=sessionMap.get(t.sessionId);return (s?.start||t.start)+'–'+(s?.end||'未確認')+' 枠内（個別時刻未公表）'}return start(t)+'–'+(end(t)||'未確認')}
  function room(t){return roomMap.get(t.roomId)?.label||t.roomId}
  function current(t,n=now()){return t.date===n.date&&C.minute(start(t))<=n.minute&&C.minute(end(t))!==null&&n.minute<C.minute(end(t))}
  function sortTalks(a,b){return a.date.localeCompare(b.date)||(C.minute(start(a))??1440)-(C.minute(start(b))??1440)||a.id.localeCompare(b.id)}
  // Natural ID order (P2 before P10) for browsing posters by board number across days.
  const TIER_RANK={S:0,A:1,B:2,C:3};
  function tierOf(t){return get('tier',t.id,baseline(t,'tier')||'B')}
  function sortByPriority(a,b){return (TIER_RANK[tierOf(a)]??9)-(TIER_RANK[tierOf(b)]??9)||sortTalks(a,b)}
  function sortById(a,b){return a.id.localeCompare(b.id,undefined,{numeric:true,sensitivity:'base'})||sortTalks(a,b)}
  function noteList(id){return allNotes().filter(n=>n.kind==='talk'&&n.talkId===id)}
  const POSTER_VISIT_LABELS={quick:'立ち寄りたい',deep:'しっかり聴きたい'};
  function posterVisit(id){
    const saved=get('prompt','posterVisit.'+id,'');
    return POSTERS.has(id)&&Object.hasOwn(POSTER_VISIT_LABELS,saved)?saved:'';
  }
  function posterVisitBadge(id){
    const visit=posterVisit(id);
    return visit?'<span class="badge">'+POSTER_VISIT_LABELS[visit]+'</span>':'';
  }
  function posterVisitControls(id){
    if(!POSTERS.has(id))return '';
    const current=posterVisit(id);
    return '<div class="actions" role="group" aria-label="ポスターの訪問スタイル">'+Object.entries(POSTER_VISIT_LABELS)
      .map(([value,label])=>button('poster-visit',label,id,'data-visit="'+value+'" aria-pressed="'+(current===value)+'"'))
      .join('')+'</div>';
  }
  function match(t,kind=bookmark){return kind==='all'||kind==='poster-quick'&&posterVisit(t.id)==='quick'||kind==='poster-deep'&&posterVisit(t.id)==='deep'||kind==='recommended'&&recommendation(t)?.recommended||kind==='attention'&&flag('attention',t.id)||kind==='planned'&&flag('planned',t.id)||kind==='either'&&(flag('planned',t.id)||flag('attention',t.id))||kind==='done'&&flag('done',t.id)||kind==='missed'&&flag('missed',t.id)||kind==='notes'&&noteList(t.id).length>0||kind==='picks'&&!!picksFor(t.id)}
  function button(action,label,id='',extra=''){return '<button data-action="'+action+'" data-id="'+esc(id)+'" '+extra+'>'+label+'</button>'}
  function flags(t){return '<div class="actions">'+['attention','planned','done','missed'].map(k=>button('flag',({attention:'★ 注目',planned:'✓ 聴講予定',done:'聴講済み',missed:'見送り'})[k],t.id,'data-kind="'+k+'" aria-pressed="'+!!flag(k,t.id)+'"')).join('')+'</div>'+posterVisitControls(t.id)}
  function pdfLink(page,label){return page?'<a href="#" data-action="pdf" data-page="'+Number(page)+'">'+esc(label||'PDF p.'+page)+'</a>':''}
  function showDialog(title,html){$('#dialogTitle').textContent=title;$('#dialogBody').innerHTML=html;if(!$('#dialog').open)$('#dialog').showModal();growAll()}
  function grow(el){if(el?.tagName==='TEXTAREA'){el.style.height='auto';el.style.height=Math.max(el.scrollHeight,170)+'px'}}
  function growAll(){document.querySelectorAll('textarea').forEach(grow)}
  function status(){const s=storageError||syncError||(folder?(busy?'フォルダ処理中':dirty?'フォルダ保存待ち':'フォルダ保存済み'):remembered?'フォルダ未接続（再接続してください）':'端末内保存 / JSONで受け渡し');$('#status').textContent=s;const rb=$('#reconnectBtn');if(rb)rb.hidden=!(remembered&&!folder);if(view==='sync'){const el=$('#syncStatus');if(el)el.textContent=s+'\n保存 '+(lastSaved||'未保存')+' / 読み込み '+(lastRead||'未確認')+(pendingRead?'\n入力が終わってから別端末の変更を取り込みます':'')}}
  function navSize(){document.documentElement.style.setProperty('--navh',Math.ceil($('nav').getBoundingClientRect().height+15)+'px');document.body.style.paddingBottom=(Math.ceil($('#clockbar').getBoundingClientRect().height)+30)+'px'}
  // Remember where the viewer was (per device, not synced) so a reload returns to the same screen.
  // Kept in the URL hash, which survives a reload even where storage does not, and in localStorage.
  const UI_KEY='cn.ui.'+CONF.id,VIEWS=['dashboard','prepare','networking','talks','schedule','topics','free','ai','settings','sync'];let scrollTimer;
  function uiState(){return {view,day,ptype,order,bookmark,session,topic:topicId,prepScope,prepDay,prepUnread:prepUnread?'1':'',open:openId}}
  let lastUI='';
  function saveUI(){const s=uiState(),snap=JSON.stringify({...s,scrollY:Math.round(window.scrollY||0)});if(snap===lastUI)return;lastUI=snap;try{localStorage.setItem(UI_KEY,snap)}catch(e){}
    try{if(typeof location!=='undefined'&&typeof history!=='undefined'&&history.replaceState){const h='#'+new URLSearchParams(Object.entries(s).filter(([,v])=>v)).toString();if(location.hash!==h)history.replaceState(null,'',h)}}catch(e){}}
  function restoreUI(){
    let s=null,stored=null;try{const h=typeof location!=='undefined'?location.hash.slice(1):'';if(h.includes('view='))s=Object.fromEntries(new URLSearchParams(h))}catch(e){}
    try{stored=JSON.parse(localStorage.getItem(UI_KEY)||'null')}catch(e){}
    s=s||stored;if(!s||typeof s!=='object')return 0;const one=(v,list)=>list.includes(v);
    if(one(s.view,VIEWS)&&!(s.view==='prepare'&&!prepCards.length)&&!(s.view==='topics'&&!TOPICS.length))view=s.view;
    if(topicById.has(s.topic))topicId=s.topic;
    if(s.day==='all'||CONF.dates.includes(s.day))day=s.day;
    if(one(s.ptype,['all','oral','poster']))ptype=s.ptype;
    if(one(s.order,['time','id','priority']))order=s.order;
    if(one(s.bookmark,['all','recommended','attention','planned','either','done','missed','notes','picks','poster-quick','poster-deep']))bookmark=s.bookmark;
    if(sessionMap.has(s.session)&&(day==='all'||sessionMap.get(s.session).date===day))session=s.session;
    if(one(s.prepScope,['oral','poster','deep','all']))prepScope=s.prepScope;
    if(s.prepDay==='all'||CONF.dates.includes(s.prepDay))prepDay=s.prepDay;
    prepUnread=s.prepUnread==='1'||s.prepUnread===true;
    if(talkMap.has(s.open)&&['talks','schedule'].includes(view))openId=forcedId=s.open;
    return stored?.view===view&&Number(stored.scrollY)>0?Number(stored.scrollY):0;
  }
  // Storage durability. Some ways of opening the file (e.g. handed over by a phone app) do not keep browser storage.
  // A reload keeps the URL hash even then, so "hash present but no saved screen and no saved state" means storage was lost.
  const storageRisks=[];let persistLabel='未確認',persistAsked=false,booted=false;
  function checkStorage(){
    try{const k='cn.probe.'+CONF.id,v=C.uid();localStorage.setItem(k,v);if(localStorage.getItem(k)!==v)throw Error('probe');localStorage.removeItem?.(k)}catch(e){storageRisks.push('この開き方ではブラウザ内に保存できません。')}
    let hadHash=false,hadUI=true;try{hadHash=typeof location!=='undefined'&&location.hash.includes('view=')}catch(e){}try{hadUI=localStorage.getItem(UI_KEY)!==null}catch(e){}
    if(hadHash&&!hadUI&&!saved)storageRisks.push('再読み込み前の保存が見つかりません。この開き方では、閉じたり再読み込みしたりすると保存が消える可能性があります。');
    try{if(typeof location!=='undefined'&&location.protocol==='content:')storageRisks.push('アプリから受け渡された形（content://）で開いているため、開くたびに保存領域が変わることがあります。')}catch(e){}
    const s=typeof navigator!=='undefined'?navigator.storage:null;
    if(!s?.persisted){persistLabel='このブラウザでは確認できません';return}
    s.persisted().then(ok=>{persistLabel=ok?'消去されにくい保存（ブラウザが許可済み）':'ブラウザの判断で消去されることがあります';if(view==='sync')render()}).catch(()=>{persistLabel='確認できません'});
  }
  // Asked on the first real change (not at load), because some browsers show a permission prompt.
  async function requestPersist(manual=false){persistAsked=true;const s=typeof navigator!=='undefined'?navigator.storage:null;
    if(!s?.persist){persistLabel='このブラウザでは確認できません';if(manual)toast('このブラウザでは設定できません');return}
    try{const ok=await s.persist();persistLabel=ok?'消去されにくい保存（ブラウザが許可済み）':'ブラウザの判断で消去されることがあります（許可されませんでした）';if(manual)toast(ok?'消去されにくい保存に設定されました':'ブラウザが許可しませんでした。JSONのバックアップを続けてください')}catch(e){persistLabel='確認できません';if(manual)toast('設定できませんでした')}
    if(view==='sync')render()}
  // Folder link state for the dashboard: browsers drop folder permission when the page is reopened, so a remembered
  // folder needs one click to reconnect. Without this notice the app looked like it was syncing when it was not.
  function folderNoticeHTML(){if(folder)return '<p class="meta">フォルダ連携中：'+esc(folder.name||'')+(lastSaved?'（最終保存 '+esc(lastSaved)+'）':'')+'</p>';
    if(remembered)return '<p class="warning">前回選んだフォルダ「'+esc(remembered.name||'')+'」と連携していません。開き直すたびに、ブラウザの安全のため再接続が必要です。</p><div class="actions">'+button('resume','フォルダに再接続')+'</div>';
    return typeof window.showDirectoryPicker==='function'?'<p class="meta">PCではフォルダ連携で、選んだフォルダへ自動で保存・読み込みできます。'+'</p><div class="actions"><button data-view="sync">フォルダ連携を設定</button></div>':''}
  function peerListHTML(){if(!folder&&!peers.size)return '';const p=n=>String(n).padStart(2,'0'),fmt=t=>{if(!t)return '時刻不明';const d=new Date(t);return (d.getMonth()+1)+'/'+d.getDate()+' '+p(d.getHours())+':'+p(d.getMinutes())};
    const rows=[...peers].sort((a,b)=>b[1]-a[1]);return '<details class="peer-files" '+(rows.length?'':'open')+'><summary>フォルダ内の他の端末・タブのファイル（'+rows.length+'件）</summary>'+(rows.length?'<ul>'+rows.map(([n,t])=>'<li><span class="code">'+esc(n)+'</span> <span class="meta">更新 '+esc(fmt(t))+'</span></li>').join('')+'</ul>':'<p class="meta">まだありません。スマホから移すときは、スマホで書き出したJSONを、ファイル名を変えずにこのフォルダへ置いてください。次の読み込み（約10秒ごと）で取り込みます。</p>')+'</details>'}
  function storageWarnings(){return storageRisks.map(r=>'<p class="warning">'+esc(r)+' JSONを書き出すか、選択だけなら「選択をコード・QRで移す」を使ってください。</p>').join('')}
  // Handoff code: selections only, shown as text and QR; importing previews the changes, then merges.
  const FIELD_LABELS={attention:'★ 注目',planned:'✓ 聴講予定',done:'聴講済み',missed:'見送り',preparation:'予習',tier:'優先度'};
  let handoffCode='',handoffDraft='',pendingHandoff=null;const TALK_IDS=DATA.talks.map(t=>t.id);
  function handoffValue(field,v,id){if(field==='preparation')return PREP_LABELS[v||'unread'];if(field==='tier'){const t=talkMap.get(id);return v||(t?baseline(t,'tier')||'B':'未設定')}return v?'あり':'なし'}
  function showHandoff(){
    handoffCode=C.encodeHandoff(engine.state,TALK_IDS);const regs=C.handoffRegisters(engine.state),on=k=>regs.filter(r=>r.field===k&&r.value===true).length;
    let qr='';if(typeof CNQR!=='undefined'){try{const sym=CNQR.encode(handoffCode,{ecl:'L'});qr=CNQR.svg(sym,'選択の受け渡しコード')+(sym.version>30?'<p class="warning">とても細かいQRコードです。PCの画面いっぱいに表示し、カメラを近づけて読み取ってください。読み取れない場合は、下のコードをコピーして送るか、JSONで受け渡してください。</p>':sym.version>20?'<p class="meta">細かいQRコードです。画面を明るくし、カメラを近づけて読み取ってください。</p>':'')}catch(e){qr='<p class="warning">コードが長いためQRコードにできません。下のコードをコピーして送るか、JSONで受け渡してください。</p>'}}
    const summary='★ 注目 '+on('attention')+'件・聴講予定 '+on('planned')+'件・聴講済み '+on('done')+'件・見送り '+on('missed')+'件・予習 '+regs.filter(r=>r.field==='preparation'&&r.value!=='unread').length+'件・優先度 '+regs.filter(r=>r.field==='tier').length+'件（解除の記録を含め '+regs.length+' 操作）';
    showDialog('選択を別の端末へ移す',(regs.length?'':'<p class="warning">まだ移す選択がありません。</p>')+'<p class="meta">'+esc(summary)+'</p>'+qr+'<ol class="meta"><li>受け取る端末のカメラでQRコードを読み取り、表示された文字列をコピーします（または下のコードをコピーして送ります）。</li><li>受け取る端末でこのアプリを開き、「保存・受け渡し」の「受け取ったコード」に貼り付けて「内容を確認」を押します。</li></ol><textarea readonly class="handoff-code" id="handoffOutput">'+esc(handoffCode)+'</textarea><div class="actions">'+button('handoff-copy','コードをコピー')+'</div><p class="meta">ポスターの訪問スタイル、メモ本文、編集した時刻・注目ポイント・質問案、交流候補、設定は含みません。これらはJSONで受け渡してください。</p>');
  }
  function checkHandoff(){
    const text=$('#handoffInput')?.value||handoffDraft;
    try{pendingHandoff=C.decodeHandoff(text,CONF.id,TALK_IDS)}catch(e){pendingHandoff=null;showDialog('コードを取り込めません','<p class="warning">'+esc(e.message)+'</p>');return}
    const {apply,older}=C.previewHandoff(engine.state,pendingHandoff),changes=apply.filter(x=>x.changes),unknown=apply.filter(x=>!talkMap.has(x.id)).length;
    const rows=changes.map(x=>{const t=talkMap.get(x.id),name=t?t.id+' '+(t.title.length>40?t.title.slice(0,40)+'…':t.title):x.id;return '<li>'+esc(name+' — '+FIELD_LABELS[x.field]+'：'+handoffValue(x.field,x.from,x.id)+' → '+handoffValue(x.field,x.to,x.id))+'</li>'}).join('');
    showDialog('取り込む内容の確認',(changes.length?'<p>この端末で変わる選択：'+changes.length+'件</p><ul class="handoff-list">'+rows+'</ul>':'<p>この端末で変わる選択はありません。</p>')+(apply.length>changes.length?'<p class="meta">値が同じ操作の記録 '+(apply.length-changes.length)+'件も取り込みます。</p>':'')+(older?'<p class="meta">この端末のほうが新しい操作 '+older+'件は変更しません。</p>':'')+(unknown?'<p class="meta">この版のHTMLにない演題 '+unknown+'件は記録だけ取り込みます。</p>':'')+(apply.length?'<div class="actions">'+button('handoff-apply','取り込む','','class="primary"')+'</div>':''));
  }
  function applyHandoff(){if(!pendingHandoff)return;if(editing){toast('編集中の内容を保存・キャンセルしてから取り込んでください');return}let changed=0;try{changed=engine.merge(pendingHandoff)}catch(e){toast(e.message);return}
    pendingHandoff=null;handoffDraft='';const input=$('#handoffInput');if(input)input.value='';localSave();$('#dialog').close();render();toast(changed+'件の操作を取り込みました')}
  // ---- Conference-day tools (B1-B3, C1-C3). Each part stays hidden or empty when its data is absent. ----
  // B2: the user's own events and travel window, stored as JSON in existing prompt registers (event.<id>, trip).
  const EVENT_PREFIX='prompt:event.';
  function myEvents(){return Object.keys(engine.state.registers).filter(k=>k.startsWith(EVENT_PREFIX)).map(k=>{try{const v=JSON.parse(engine.state.registers[k].value||'null');return v&&typeof v==='object'&&!v.deleted&&v.title?{...v,id:k.slice(EVENT_PREFIX.length)}:null}catch(e){return null}}).filter(Boolean).sort((a,b)=>(a.date||'9').localeCompare(b.date||'9')||(a.start||'99').localeCompare(b.start||'99'))}
  function trip(){try{const v=JSON.parse(get('prompt','trip','')||'{}');return v&&typeof v==='object'?v:{}}catch(e){return {}}}
  function outsideTrip(date,s,e){const tr=trip(),a=tr.arriveDate?tr.arriveDate+' '+(tr.arriveTime||'00:00'):'',d=tr.departDate?tr.departDate+' '+(tr.departTime||'23:59'):'';if(!date)return false;return !!((a&&date+' '+(s||'23:59')<a)||(d&&date+' '+(e||s||'00:00')>d))}
  function overlapMin(ev,t){const a=C.minute(ev.start),b=C.minute(ev.end)??(a===null?null:a+30),x=C.minute(start(t)),y=C.minute(end(t));if([a,b,x,y].some(v=>v===null))return 0;return Math.max(0,Math.min(b,y)-Math.max(a,x))}
  function eventClashes(ev){return DATA.talks.filter(t=>flag('planned',t.id)&&t.date===ev.date&&overlapMin(ev,t)>0)}
  function myPlanHTML(){
    const tr=trip(),evs=myEvents().filter(e=>day==='all'||e.date===day||!e.date);
    const tripText=tr.arriveDate||tr.departDate?'参加期間：'+(tr.arriveDate?tr.arriveDate+' '+(tr.arriveTime||''):'未設定')+' 〜 '+(tr.departDate?tr.departDate+' '+(tr.departTime||''):'未設定'):'到着・出発を入れると、その範囲外の聴講予定・自分の予定に印が付きます。';
    return '<details class="goals my-plan" open><summary>自分の予定（'+evs.length+'件）</summary><p class="meta">'+esc(tripText)+'</p><div class="actions">'+button('add-event','＋ 自分の予定を追加')+button('edit-trip','到着・出発を設定')+button('plan-sheet','印刷用の予定表')+'</div>'
      +evs.map(ev=>{const cl=eventClashes(ev),who=ev.contactId?contacts().find(p=>p.id===ev.contactId):null;return '<div class="session-row" data-event="'+esc(ev.id)+'"><b>'+esc((ev.date?ev.date.slice(5):'日付なし')+' '+(ev.start||'')+(ev.end?'–'+ev.end:''))+'</b> '+esc(ev.title)+(ev.place?' <span class="meta">'+esc(ev.place)+'</span>':'')+(who?' <span class="badge">'+esc(who.name)+'さん</span>':'')+(ev.note?'<div class="meta">'+esc(ev.note)+'</div>':'')
        +(cl.length?'<div class="warning">聴講予定と重複：'+cl.map(t=>esc(t.id)+' '+overlapMin(ev,t)+'分').join(' / ')+'</div>':'')+(outsideTrip(ev.date,ev.start,ev.end)?'<div class="warning">到着前・出発後の予定です</div>':'')+'<div class="actions">'+button('edit-event','編集',ev.id)+button('delete-event','削除',ev.id)+'</div></div>'}).join('')+'</details>';
  }
  function showEventForm(id='',preset={}){
    const ev=id?myEvents().find(e=>e.id===id):preset;if(!ev)return;const date=ev.date??(day!=='all'?day:''),dates=[...new Set([...CONF.dates,date].filter(Boolean))];
    showDialog(id?'自分の予定を編集':'自分の予定を追加','<form data-form="event" data-id="'+esc(id)+'"><label>内容（必須）<input name="title" value="'+esc(ev.title||'')+'"></label><div class="form-grid"><label>日付<select name="date"><option value="">日付なし</option>'+dates.map(d=>'<option '+(date===d?'selected':'')+'>'+esc(d)+'</option>').join('')+'</select></label><label>場所<input name="place" value="'+esc(ev.place||'')+'"></label><label>開始<input name="start" type="time" value="'+esc(ev.start||'')+'"></label><label>終了<input name="end" type="time" value="'+esc(ev.end||'')+'"></label></div><label>メモ<textarea name="note">'+esc(ev.note||'')+'</textarea></label>'
      +(contacts().some(p=>!p.hidden)?'<label>会う人<select name="contactId"><option value="">なし</option>'+contacts().filter(p=>!p.hidden).map(p=>'<option value="'+esc(p.id)+'" '+(ev.contactId===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></label>':'')+'<div class="actions"><button class="primary">保存</button>'+button('close','キャンセル')+'</div></form>');
  }
  function saveEvent(id,vals){
    const title=String(vals.title||'').trim();if(!title){toast('内容を入力してください');return}
    const s=String(vals.start||''),e=String(vals.end||'');if(s&&C.minute(s)===null||e&&(C.minute(e)===null||s&&C.minute(e)<=C.minute(s))){toast('時刻を確認してください（終了は開始より後）');return}
    const key=id||'e-'+C.uid().replace(/[^\w-]/g,'').slice(0,12),rec={title,date:/^\d{4}-\d{2}-\d{2}$/.test(vals.date||'')?vals.date:'',start:s,end:e,place:String(vals.place||'').trim(),note:String(vals.note||'').trim(),contactId:String(vals.contactId||'')};
    update('prompt','event.'+key,JSON.stringify(rec));$('#dialog').close();render();toast('予定を保存しました');
  }
  function showTripForm(){const tr=trip(),f=(n,label,type)=>'<label>'+label+'<input name="'+n+'" type="'+type+'" value="'+esc(tr[n]||'')+'"></label>';showDialog('到着・出発','<form data-form="trip"><div class="form-grid">'+f('arriveDate','到着日','date')+f('arriveTime','到着時刻','time')+f('departDate','出発日','date')+f('departTime','出発時刻','time')+'</div><p class="meta">空欄の項目は制限なしとして扱います。</p><div class="actions"><button class="primary">保存</button>'+button('close','キャンセル')+'</div></form>')}
  function saveTrip(vals){const rec={};for(const k of ['arriveDate','departDate'])if(/^\d{4}-\d{2}-\d{2}$/.test(vals[k]||''))rec[k]=vals[k];for(const k of ['arriveTime','departTime'])if(C.minute(vals[k]||'')!==null)rec[k]=vals[k];update('prompt','trip',Object.keys(rec).length?JSON.stringify(rec):'');$('#dialog').close();render();toast('到着・出発を保存しました')}
  // B1: planned posters in board order per poster session, with "seen" (= attended) toggles, and a printable day sheet.
  function posterRouteHTML(){
    const list=DATA.talks.filter(t=>onDay(t)&&flag('planned',t.id)&&ptypeOf(t)==='poster').sort(sortById);if(!list.length)return '';
    const groups=new Map();for(const t of list){if(!groups.has(t.sessionId))groups.set(t.sessionId,[]);groups.get(t.sessionId).push(t)}
    return '<details class="goals poster-route" open><summary>ポスター巡回リスト（掲示番号順・'+list.length+'件）</summary><p class="meta">番号順に回ると移動が短くなります。見たら「見た」を押すと聴講済みになります。</p>'+[...groups].map(([sid,ts])=>{const s=sessionMap.get(sid)||{},seen=ts.filter(t=>flag('done',t.id)).length;
      return '<div class="poster-block"><h3>'+esc((s.date||ts[0].date)+' '+(s.start||start(ts[0]))+'–'+(s.end||end(ts[0]))+' '+(s.title||sid))+'</h3><p class="meta">'+esc(room(ts[0]))+' / 見た '+seen+' / '+ts.length+' 件</p><ol class="route-list">'+ts.map(t=>'<li data-route="'+esc(t.id)+'"><span class="code">'+esc(t.id)+'</span> '+esc(t.title.length>60?t.title.slice(0,60)+'…':t.title)+' '+posterVisitBadge(t.id)+button('flag','見た',t.id,'data-kind="done" aria-pressed="'+!!flag('done',t.id)+'"')+button('open','開く',t.id)+'</li>').join('')+'</ol></div>'}).join('')+'</details>';
  }
  function renderSheet(){
    const days=day==='all'?CONF.dates:[day],p=n=>String(n).padStart(2,'0'),d0=new Date();
    let html='<div class="actions">'+button('print-plan','印刷する')+'<button data-view="schedule">聴講予定へ戻る</button></div><h2>予定表</h2><p class="meta">'+esc(CONF.name)+' / 作成 '+d0.getFullYear()+'-'+p(d0.getMonth()+1)+'-'+p(d0.getDate())+' '+p(d0.getHours())+':'+p(d0.getMinutes())+'</p>';
    for(const d of days){const items=[],posters=new Map();
      for(const t of DATA.talks.filter(t=>t.date===d&&flag('planned',t.id))){if(ptypeOf(t)==='poster'){if(!posters.has(t.sessionId))posters.set(t.sessionId,[]);posters.get(t.sessionId).push(t)}else items.push({start:start(t),end:end(t),html:'<b>'+esc(t.id)+'</b> '+esc(t.title)+' <span class="meta">'+esc(room(t))+'</span>'+(flag('done',t.id)?' <span class="meta">（聴講済み）</span>':'')})}
      for(const [sid,ts] of posters){const s=sessionMap.get(sid)||{};ts.sort(sortById);items.push({start:s.start||start(ts[0]),end:s.end||end(ts[0]),html:'<b>'+esc(s.title||'ポスター')+'</b> <span class="meta">'+esc(room(ts[0]))+'</span><ol class="sheet-posters">'+ts.map(t=>'<li>'+(flag('done',t.id)?'☑':'☐')+' <b>'+esc(t.id)+'</b> '+esc(t.title)+'</li>').join('')+'</ol>'})}
      for(const ev of myEvents().filter(e=>e.date===d))items.push({start:ev.start,end:ev.end,html:'<b>'+esc(ev.title)+'</b>'+(ev.place?' <span class="meta">'+esc(ev.place)+'</span>':'')+(ev.note?'<div class="meta">'+esc(ev.note)+'</div>':'')});
      items.sort((a,b)=>(C.minute(a.start)??1440)-(C.minute(b.start)??1440));
      html+='<section class="sheet-day"><h3>'+esc(d)+'</h3>'+(items.length?'<table class="sheet"><tbody>'+items.map(i=>'<tr><td class="time">'+esc((i.start||'')+(i.end?'–'+i.end:''))+'</td><td>'+i.html+'</td></tr>').join('')+'</tbody></table>':'<p class="meta">予定はありません</p>')+'</section>'}
    $('#content').innerHTML=html;
  }
  // B3: extra AI candidates imported as JSON at any time (no rebuild). Display only; never turned into the user's stars.
  const PICKS_PREFIX='prompt:picks.';let pickCache=null;
  function pickSets(){return Object.keys(engine.state.registers).filter(k=>k.startsWith(PICKS_PREFIX)).map(k=>{try{const v=JSON.parse(engine.state.registers[k].value||'null');return v&&Array.isArray(v.items)?{...v,id:k.slice(PICKS_PREFIX.length)}:null}catch(e){return null}}).filter(Boolean)}
  function picksFor(id){if(!pickCache){pickCache=new Map();for(const s of pickSets())for(const it of s.items){if(!pickCache.has(it.id))pickCache.set(it.id,[]);pickCache.get(it.id).push({set:s.title,reason:it.reason,tier:it.tier})}}return pickCache.get(id)}
  function parsePicks(text){
    let p;try{p=JSON.parse(String(text||'').trim().replace(/^```(?:json)?\s*|\s*```$/g,''))}catch(e){throw Error('JSONとして読めません')}
    if(!p||p.format!=='conference-navigator-picks')throw Error('format が conference-navigator-picks のJSONではありません');
    if(p.conferenceId!==CONF.id)throw Error('この学会の候補ではありません（conferenceId が違います）');
    if(!Array.isArray(p.items)||!p.items.length)throw Error('items が空です');
    const items=[],unknown=[];for(const it of p.items.slice(0,500)){const id=String(it?.presentationId||'');if(!talkMap.has(id)){unknown.push(id);continue}if(!items.some(x=>x.id===id))items.push({id,reason:String(it.reason||'').slice(0,600),tier:['S','A','B','C'].includes(it.tier)?it.tier:''})}
    if(!items.length)throw Error('この学会の演題番号が1件もありません');
    return {title:String(p.title||'追加の候補').slice(0,60),items,unknown};
  }
  function picksPrompt(){const mine=DATA.talks.filter(t=>flag('attention',t.id)||flag('planned',t.id)).map(t=>t.id);return 'この学会（ID：'+CONF.id+'）の要旨集から、次の関心に合う演題を追加で選んでください。既に選んでいる演題は除きます。\n関心：'+(INTEREST.profile||CONF.profile||'（ここに関心を書く）')+'\n既に選んでいる演題：'+(mine.join(' ')||'なし')+'\n\n出力は次の形式のJSONだけにしてください。演題番号はアプリの表記どおりに書き、理由は要旨に書かれている内容だけにしてください。\n{"format":"conference-navigator-picks","conferenceId":"'+CONF.id+'","title":"追加候補（観点を短く）","items":[{"presentationId":"演題番号","reason":"選んだ理由","tier":"A"}]}'}
  function picksCardHTML(){const sets=pickSets();return '<article class="card"><h3>追加の候補を取り込む</h3><p>AIに別の観点で選んでもらった候補（JSON）を、アプリを作り直さずに取り込みます。「分類」の「追加の候補」で一覧でき、各演題に理由が表示されます。自分の注目・聴講予定は変わりません。</p><div class="actions">'+button('picks-prompt','依頼文をコピー')+'</div><label>候補のJSON<textarea id="picksInput" placeholder=\'{"format":"conference-navigator-picks", ...}\'></textarea></label><div class="actions">'+button('picks-import','取り込む')+'</div>'+(sets.length?'<h4>取り込んだ候補</h4>'+sets.map(s=>'<div class="session-row">'+esc(s.title)+'（'+s.items.length+'件'+(s.importedAt?'・'+esc(String(s.importedAt).slice(0,10)):'')+'） '+button('picks-delete','削除',s.id)+'</div>').join(''):'')+'</article>'}
  // C1/C2: related talks. Same authors (exact name match) and similar content by TF-IDF over words (Latin) and
  // character pairs (Japanese/Chinese) in title, keywords and abstract. Computed in the browser on first use.
  const STOP=new Set('the and for with from that this are was were which have has been using used use can our these their into also its than such between both based show shows showed study results result here not but all two one may most more other new well while via they them there then when where each only over under after before about through'.split(' '));
  let simIndex=null,authorIndex=null;const simCache=new Map();
  function tokens(text){const out=new Map(),add=w=>out.set(w,(out.get(w)||0)+1),s=String(text||'').toLowerCase();for(const w of s.match(/[a-z][a-z0-9-]{2,}/g)||[])if(!STOP.has(w))add(w);for(const run of s.match(/[぀-ヿ㐀-鿿]+/g)||[])for(let i=0;i+1<run.length;i++)add(run.slice(i,i+2));return out}
  function buildSim(){
    const docs=DATA.talks.filter(isTalk).map(t=>({id:t.id,tf:tokens(t.title+' '+t.title+' '+(t.keywords||[]).join(' ')+' '+(t.abstract||''))})),df=new Map(),N=docs.length,post=new Map(),vecs=new Map();
    for(const d of docs)for(const w of d.tf.keys())df.set(w,(df.get(w)||0)+1);
    for(const d of docs){const v=new Map();let norm=0;for(const [w,c] of d.tf){const n=df.get(w);if(n<2||n>N*0.5)continue;const x=(1+Math.log(c))*Math.log(N/n);v.set(w,x);norm+=x*x}norm=Math.sqrt(norm)||1;for(const [w,x] of v){const y=x/norm;v.set(w,y);if(!post.has(w))post.set(w,[]);post.get(w).push([d.id,y])}vecs.set(d.id,v)}
    return {post,vecs};
  }
  function similarTalks(id,n=5){if(simCache.has(id))return simCache.get(id);simIndex=simIndex||buildSim();const v=simIndex.vecs.get(id),score=new Map();if(v)for(const [w,x] of v)for(const [o,y] of simIndex.post.get(w)||[])if(o!==id)score.set(o,(score.get(o)||0)+x*y);
    const out=[...score].filter(([,s])=>s>=0.12).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([o,s])=>({t:talkMap.get(o),s}));simCache.set(id,out);return out}
  function isTalk(t){return (t.kind||'talk')==='talk'}
  const normName=s=>String(s||'').replace(/[\s　]+/g,' ').trim().toLowerCase();
  function sameAuthorTalks(t){
    if(!authorIndex){authorIndex=new Map();for(const x of DATA.talks.filter(isTalk))for(const a of x.authors||[]){const k=normName(a.name);if(!k)continue;if(!authorIndex.has(k))authorIndex.set(k,new Set());authorIndex.get(k).add(x.id)}}
    const res=new Map();for(const a of t.authors||[])for(const id of authorIndex.get(normName(a.name))||[])if(id!==t.id){if(!res.has(id))res.set(id,[]);res.get(id).push(a.name)}
    return [...res].map(([id,names])=>({t:talkMap.get(id),names})).sort((a,b)=>b.names.length-a.names.length||sortTalks(a.t,b.t)).slice(0,10);
  }
  function relatedHTML(t){
    if(!isTalk(t))return '';const same=sameAuthorTalks(t),sim=similarTalks(t.id).filter(x=>!same.some(y=>y.t.id===x.t.id));if(!same.length&&!sim.length)return '';
    const row=(x,extra)=>'<li><span class="code">'+esc(x.id)+'</span> '+esc(x.date.slice(5)+' '+range(x)+' '+(x.title.length>70?x.title.slice(0,70)+'…':x.title))+(extra?' <span class="meta">'+esc(extra)+'</span>':'')+['attention','planned'].filter(k=>flag(k,x.id)).map(k=>' <span class="badge">'+(k==='attention'?'★ 注目':'✓ 聴講予定')+'</span>').join('')+' '+button('open','開く',x.id)+'</li>';
    return '<details class="related"><summary>関連する演題（同じ著者 '+same.length+'件・内容が近い '+sim.length+'件）</summary>'+(same.length?'<h4>同じ著者の発表</h4><ul class="related-list">'+same.map(x=>row(x.t,'共通：'+x.names.join('、'))).join('')+'</ul>':'')+(sim.length?'<h4>内容が近い演題（題名・要旨の語の重なりによる自動推定）</h4><ul class="related-list">'+sim.map(x=>row(x.t,'')).join('')+'</ul>':'')+'</details>';
  }
  // C3: topic overview from the AI topic map, with the user's own counts per topic.
  function renderTopics(){const notes=new Set(allNotes().filter(n=>n.kind==='talk').map(n=>n.talkId));
    $('#content').innerHTML='<section class="prep-intro"><div class="eyebrow">TOPICS</div><h2>トピック別の俯瞰</h2><p class="meta">AIが演題を分類したトピックです。自分の注目・聴講予定がどこに集まっているか、手薄なところはどこかを確認できます。</p></section>'
      +TOPICS.map(x=>{const ts=x.presentationIds.map(id=>talkMap.get(id)).filter(Boolean),c=k=>ts.filter(t=>flag(k,t.id)).length;return '<article class="card topic-card" data-topic="'+esc(x.id)+'"><h3>'+esc(x.label||x.id)+'</h3>'+(x.summary?'<p class="meta">'+esc(x.summary)+'</p>':'')+'<div class="dash-tiles">'+[['演題',ts.length],['AIおすすめ',ts.filter(t=>recommendation(t)?.recommended).length],['★ 注目',c('attention')],['聴講予定',c('planned')],['聴講済み',c('done')],['メモあり',ts.filter(t=>notes.has(t.id)).length]].map(([k,v])=>'<div class="tile"><div class="meta">'+k+'</div><b>'+v+'</b></div>').join('')+'</div><div class="actions">'+button('topic-open','このトピックの演題を見る',x.id)+'</div></article>'}).join('')}
  function renderFilters(){
    $('#filters').hidden=!['talks','schedule'].includes(view);
    $('#date').innerHTML='<option value="all" '+(day==='all'?'selected':'')+'>全日程</option>'+CONF.dates.map(d=>'<option value="'+esc(d)+'" '+(day===d?'selected':'')+'>'+esc(d)+'</option>').join('');
    $('#posterVisitQuick').hidden=$('#posterVisitDeep').hidden=!POSTERS.size;
    $('#bookmark').value=view==='schedule'?'planned':bookmark;$('#bookmark').disabled=view==='schedule';
    $('#ptype').hidden=!hasTypes;$('#ptype').value=ptype;$('#sort').value=order;
    $('#session').innerHTML='<option value="">'+(day==='all'?'全日程のすべての枠':'この日のすべての枠')+'</option>'+DATA.sessions.filter(s=>day==='all'||s.date===day).map(s=>'<option value="'+esc(s.id)+'" '+(session===s.id?'selected':'')+'>'+esc((day==='all'?s.date.slice(5)+' ':'')+s.start+' '+s.roomId+' '+s.title)+'</option>').join('');
  }
  function render(){
    document.querySelectorAll('nav [data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));renderFilters();
    if(view==='talks'||view==='schedule')renderTalks();else if(view==='dashboard')renderDashboard();else if(view==='settings')renderSettings();else if(view==='prepare')renderPreparation();else if(view==='networking')renderNetworking();else if(view==='free')renderFree();else if(view==='ai')renderAI();else if(view==='topics')renderTopics();else if(view==='sheet')renderSheet();else renderSync();
    if(ANALYSIS.preview&&['prepare','networking'].includes(view))$('#content').innerHTML='<div class="warning">プレビュー：関心・候補・予定の確認が完了していません。予定は未確定です。</div>'+$('#content').innerHTML;
    if(view==='prepare'&&DATA.talks.some(t=>t.source?.status!=='verified'))$('#content').innerHTML='<div class="warning">原本との照合が未完了の演題を含む暫定版です。予習の整理と原本を併せて確認してください。</div>'+$('#content').innerHTML;
    growAll();status();navSize();saveUI();
  }
  function prepControls(id){
    return '<label>自分の予習状況 <select data-preparation="'+esc(id)+'" aria-label="'+esc(id)+'の予習状況">'+Object.entries(PREP_LABELS).map(([k,label])=>'<option value="'+k+'" '+(get('preparation',id,'unread')===k?'selected':'')+'>'+label+'</option>').join('')+'</select></label>';
  }
  function prepBody(p,t){
    return '<p class="prep-summary">'+esc(p.summary)+'</p><p><b>聴く・見るポイント</b><br>'+esc(p.listenFor)+'</p><p class="meta"><b>対象・適用範囲</b> '+esc(p.applicationLimit||'')+'</p>'+(p.prerequisites?.length?'<div class="meta">予習キーワード：'+esc(p.prerequisites.join(' / '))+'</div>':'')+(p.question?'<p class="prep-question"><b>質問の入口</b><br>'+esc(get('question',t.id,p.question))+'</p>':'')+prepControls(t.id);
  }
  function agendaHTML(){
    const s=ANALYSIS.schedule||{};
    const flexible=s.flexibleBlocks||[],events=s.supplementaryEvents||[];
    return '<details class="goals"><summary>参加予定・ポスター時間</summary>'+CONF.dates.map(d=>'<p><b>'+esc(d)+'</b><br>'+planItems.filter(p=>(p.kind==='talk'?talkMap.get(p.presentationId)?.date:p.date)===d).map(p=>{const t=talkMap.get(p.presentationId);return '<span class="agenda-item">'+esc(p.kind==='talk'?(t?.start+' '+t?.id):(p.start+' '+p.title))+'</span>'}).join('')+'</p>'+flexible.filter(b=>b.date===d).map(b=>'<p>'+esc(b.start+'–'+b.end+' '+b.title)+'<br><span class="meta">'+esc(b.note||'')+'</span></p>').join('')+events.filter(e=>e.date===d).map(e=>'<p><b>'+esc(e.start+'〜 '+e.title)+'</b><br>'+esc(e.venue||'')+'<br><span class="meta">'+esc(e.note||'')+'</span></p>').join('')).join('')+'</details>';
  }
  function renderPreparation(){
    const cards=prepCards.filter(p=>{const t=talkMap.get(p.presentationId);return t&&(prepDay==='all'||t.date===prepDay)&&(prepScope==='all'||prepScope==='deep'&&p.deepDive||prepScope===ptypeOf(t))&&(!prepUnread||get('preparation',t.id,'unread')==='unread')});
    const read=prepCards.filter(p=>get('preparation',p.presentationId,'unread')!=='unread').length;
    let html='<section class="prep-intro"><div class="eyebrow">READ · THINK · ASK</div><h2>短くつかんで、気になる発表を深く</h2><p>概要を読んで、聴きたい点を一つ決める。AIの予習と自分の記録を使って準備できます。</p><div class="prep-progress">'+read+' / '+prepCards.length+' 件を概要確認 <progress max="'+prepCards.length+'" value="'+read+'" aria-label="予習の進捗"></progress></div><p class="meta">要旨に基づくAIの整理です。出典の確認状態は各演題の原本リンクで確認できます。予習状況・注目・聴講予定はそれぞれ別に保存されます。</p></section>'+agendaHTML();
    html+='<div class="prep-tools actions">'+Object.entries({oral:'全口頭講演',poster:'注目ポスター',deep:'重点予習',all:'すべて'}).map(([k,label])=>button('prep-scope',label,k,'aria-pressed="'+(prepScope===k)+'"')).join('')+'<select id="prepDate" aria-label="予習の日付"><option value="all">全日程</option>'+CONF.dates.map(d=>'<option value="'+esc(d)+'" '+(prepDay===d?'selected':'')+'>'+esc(d)+'</option>').join('')+'</select>'+button('prep-unread','未読だけ','','aria-pressed="'+prepUnread+'"')+'</div><p class="meta">'+cards.length+'件'+(prepScope==='poster'?' / 注目候補から選んで見学。全件の巡回を前提にしていません。':'')+'</p>';
    html+=cards.map(p=>{const t=talkMap.get(p.presentationId);return '<article class="card preparation-card" data-prep-card="'+esc(t.id)+'"><div class="meta">'+esc(t.date+' / '+range(t))+'</div><div class="actions"><span class="code">'+esc(t.id)+'</span>'+(p.priorityLabel?'<span class="badge">'+esc(p.priorityLabel)+'</span>':'')+(p.deepDive?'<span class="badge">重点予習</span>':'')+'</div><h3>'+esc(t.title)+'</h3>'+prepBody(p,t)+abstractDetails(t)+'<div class="actions">'+pdfLink(t.source?.pdfPage,'原本PDF p.'+t.source?.pdfPage)+button('open','要旨・著者・メモを開く',t.id)+button('flag','★ 注目',t.id,'data-kind="attention" aria-pressed="'+!!flag('attention',t.id)+'"')+'</div></article>'}).join('');
    $('#content').innerHTML=html+(cards.length?'':'<p class="empty">条件に合う予習はありません</p>');
  }
  // Networking candidates: AI proposals stay read-only data. The user's additions, edits and removals are kept
  // per person as JSON in the existing prompt register (contact.<id>) so state from this build stays importable by older builds.
  const CONTACT_PREFIX='prompt:contact.';
  function contactOverride(id){const raw=get('prompt','contact.'+id,'');if(!raw)return null;try{const v=JSON.parse(raw);return v&&typeof v==='object'&&!Array.isArray(v)?v:null}catch(e){return null}}
  function contacts(){
    const out=[],seen=new Set();
    for(const p of networking.people||[]){seen.add(p.id);const o=contactOverride(p.id);out.push(o?.deleted?{...p,source:'ai',hidden:true}:{...p,...(o||{}),id:p.id,source:'ai',edited:!!o})}
    const mine=Object.keys(engine.state.registers).filter(k=>k.startsWith(CONTACT_PREFIX)).map(k=>k.slice(CONTACT_PREFIX.length)).filter(id=>!seen.has(id)).map(id=>({...contactOverride(id),id,source:'user'})).filter(p=>!p.deleted&&p.name);
    return [...out,...mine.sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||'')))];
  }
  function personCard(p){
    const origin=p.source==='user'?'自分で追加':p.edited?'AI候補・編集済み':'AI候補';
    return '<article class="card" data-person="'+esc(p.id)+'"><span class="badge">'+esc(p.priority||'交流候補')+'</span><span class="badge">'+origin+'</span><h3>'+esc(p.name)+'さん</h3><div class="meta">'+esc(p.affiliation||'')+' / 懇親会出席：'+(p.attendanceStatus==='confirmed'?'確認済み':'未確認')+'</div>'
      +(p.topic||p.reason?'<p>'+(p.topic?'<b>'+esc(p.topic)+'</b><br>':'')+esc(p.reason||'')+'</p>':'')+(p.opener?'<p><b>話しかけ方</b><br>'+esc(p.opener)+'</p>':'')+(p.question?'<p class="prep-question"><b>質問例</b><br>'+esc(p.question)+'</p>':'')+(p.opportunity?'<p class="meta">'+esc(p.opportunity)+'</p>':'')
      +'<div class="actions">'+(p.presentationIds||[]).filter(id=>talkMap.has(id)).map(id=>button('open',esc(id)+'を開く',id)).join('')+'</div><div class="actions">'+button('contact-note','会話メモを書く',p.id)+button('person-event','会う予定を追加',p.id)+button('edit-person','編集',p.id)+button('delete-person','削除',p.id)+'</div></article>';
  }
  function renderNetworking(){
    const events=ANALYSIS.schedule?.supplementaryEvents||[],list=contacts(),hidden=list.filter(p=>p.hidden);
    $('#content').innerHTML='<section class="prep-intro"><div class="eyebrow">MEET · DISCUSS</div><h2>発表から会話を始める</h2><p>'+esc(networking.note||'関連する発表を入口にした交流候補です。参加の有無は現地で確認してください。')+'</p><div class="actions">'+button('add-person','＋ 交流候補を追加')+'</div></section>'
      +events.map(e=>'<article class="card"><h3>'+esc(e.date+' '+e.start+'〜 '+e.title)+'</h3><p>'+esc(e.venue||'')+'</p><p class="meta">'+esc(e.note||'')+'</p></article>').join('')
      +(networking.introduction?'<details><summary>自己紹介のたたき台</summary><p>'+esc(networking.introduction)+'</p></details>':'')
      +(list.some(p=>!p.hidden)?list.filter(p=>!p.hidden).map(personCard).join(''):'<p class="empty">交流候補はありません。「＋ 交流候補を追加」で登録できます。</p>')
      +(hidden.length?'<details><summary>削除したAI候補（'+hidden.length+'）</summary>'+hidden.map(p=>'<div class="session-row">'+esc(p.name)+'さん '+button('restore-person','元に戻す',p.id)+'</div>').join('')+'</details>':'');
  }
  function showPersonForm(id=''){
    const p=id?contacts().find(x=>x.id===id):{};if(!p)return;
    const field=(name,label,multi)=>'<label>'+label+(multi?'<textarea name="'+name+'">'+esc(p[name]||'')+'</textarea>':'<input name="'+name+'" value="'+esc(p[name]||'')+'">')+'</label>';
    showDialog(id?'交流候補を編集':'交流候補を追加','<form data-form="person" data-id="'+esc(id)+'">'+field('name','氏名（必須）')+field('affiliation','所属')+field('priority','分類（例：まず話したい）')+field('topic','話したい話題')+field('reason','接点・理由',true)+field('opener','話しかけ方',true)+field('question','質問例',true)+field('opportunity','会える機会・メモ',true)
      +'<label>関連演題の番号（空白・カンマ区切り）<input name="presentationIds" value="'+esc((p.presentationIds||[]).join(' '))+'"></label><label>懇親会出席<select name="attendanceStatus"><option value="unknown">未確認</option><option value="confirmed" '+(p.attendanceStatus==='confirmed'?'selected':'')+'>確認済み</option></select></label>'
      +(p.source==='ai'?'<p class="meta">AI候補の内容を上書きします。元のAI候補は削除→元に戻すで復元できます。</p>':'')+'<div class="actions"><button class="primary">保存</button>'+button('close','キャンセル')+'</div></form>');
  }
  function savePerson(id,vals){
    const name=String(vals.name||'').trim();if(!name){toast('氏名を入力してください');return}
    const ids=String(vals.presentationIds||'').split(/[\s,、，]+/).filter(Boolean),valid=ids.filter(x=>talkMap.has(x));
    const old=id?contacts().find(x=>x.id===id):null,key=id||'u-'+C.uid().replace(/[^\w-]/g,'').slice(0,12);
    const rec={name,attendanceStatus:vals.attendanceStatus==='confirmed'?'confirmed':'unknown',presentationIds:valid,createdAt:old?.createdAt||new Date().toISOString()};
    for(const k of ['affiliation','priority','topic','reason','opener','question','opportunity'])rec[k]=String(vals[k]||'').trim();
    update('prompt','contact.'+key,JSON.stringify(rec));$('#dialog').close();render();
    toast(valid.length<ids.length?'保存しました（存在しない演題番号は除外：'+ids.filter(x=>!talkMap.has(x)).join(' ')+'）':'保存しました');
  }
  function renderTalks(){
    const kind=view==='schedule'?'planned':bookmark,byTime=order==='time',sorter=order==='id'?sortById:order==='priority'?sortByPriority:sortTalks;
    const terms=searchTerms(query);
    const topicObj=topicById.get(topicId),topicSet=topicObj?new Set(topicObj.presentationIds):null;
    let rows=DATA.talks.filter(t=>onDay(t)&&(ptype==='all'||ptypeOf(t)===ptype)&&(!session||t.sessionId===session)&&(!topicSet||topicSet.has(t.id))&&match(t,kind)&&matchesSearch(textIndex.get(t.id),terms)).sort(sorter);
    if(forcedId&&!rows.some(t=>t.id===forcedId)){const t=talkMap.get(forcedId);if(t)rows.push(t);rows.sort(sorter)}
    const all=rows.slice(),shown=rows.slice(0,limit),notesByTalk=new Map(allNotes().filter(n=>n.kind==='talk').map(n=>[n.talkId,true]));
    $('#filterSummary').textContent=(topicObj?'トピック：'+(topicObj.label||topicObj.id)+' · ':'')+(session?'この枠の全演題 · ':'')+rows.length+'件'+(session?'（枠の絞り込み中）':'')+' · '+({time:'時間順',id:'演題番号順',priority:'優先度順（S→C、同順位は時間順）'})[order];
    let html=ANALYSIS.preview?'<div class="warning">プレビュー：関心・候補・予定の確認が完了していません。予定は未確定です。</div>':'';html+=session?button('clear-session','枠の絞り込みを解除'):'';html+=topicObj?button('clear-topic','トピックの絞り込みを解除'):'';if(view==='schedule')html+=myPlanHTML()+(ptype!=='oral'?posterRouteHTML():'');if(view==='schedule'&&planItems.length)html+='<details><summary>AIの聴講予定案（自分の聴講予定とは別）</summary>'+planItems.map(p=>{const talk=talkMap.get(p.presentationId);return '<div>'+esc(p.kind==='talk'?(talk?.date+' '+(p.start||talk?.start)+'–'+(p.end||talk?.end)+' '+(talk?.title||p.presentationId)):(p.date+' '+p.start+'–'+p.end+' '+(p.title||'固定予定')))+'</div>'}).join('')+button('adopt-plan','この案を聴講予定に追加')+'</details>';
    if(view==='schedule'&&ptype!=='oral')html+=posterPlanHTML();
    if(shown.some(t=>t.source?.status!=='verified'))html+='<p class="meta">「原本未照合」の印は、著者・本文などの原本との最終照合が済んでいないことを示します。重要な情報は原本PDFで確認してください。</p>';
    let previous=null;
    for(const t of shown){
      // Day headings and transfer hints only make sense when rows follow the clock.
      if(byTime&&day==='all'&&previous?.date!==t.date)html+='<h3 class="day-heading">'+esc(t.date)+'</h3>';
      if(byTime&&view==='schedule'&&previous&&previous.date===t.date&&previous.roomId!==t.roomId){const before=C.minute(end(previous)),after=C.minute(start(t)),gap=before===null||after===null?NaN:after-before;html+='<div class="transfer">会場移動　'+esc(room(previous))+' → '+esc(room(t))+(Number.isFinite(gap)?' / '+(gap>=0?'空き '+gap+'分':'時刻重複'):'')+' '+button('maps','会場図',t.roomId)+'</div>'}
      const collisions=view==='schedule'?all.filter(x=>x.id!==t.id&&clash(t,x)>0):[];
      html+='<article class="card" data-talk="'+esc(t.id)+'"><div class="talk-heading"><div><div class="time">'+esc(range(t))+'</div><div class="meta">'+esc(room(t))+'</div><div class="code">'+esc(t.id)+'</div></div><div><button class="open-talk" data-action="open" data-id="'+esc(t.id)+'" aria-expanded="'+(openId===t.id)+'">'+esc(t.title)+'</button><div class="meta">'+esc(t.authors.map(a=>(a.presenting?'○':'')+a.name+(a.affiliation?'（'+a.affiliation+'）':'')).join('、'))+'</div><div>'+['attention','planned','done','missed'].filter(k=>flag(k,t.id)).map(k=>'<span class="badge">'+({attention:'★ 注目',planned:'✓ 聴講予定',done:'聴講済み',missed:'見送り'})[k]+'</span>').join('')+(recommendation(t)?.recommended?'<span class="badge">AIおすすめ</span>':'')+(notesByTalk.has(t.id)?'<span class="badge">メモあり</span>':'')+(picksFor(t.id)?'<span class="badge">追加候補</span>':'')+posterVisitBadge(t.id)+'<span class="badge">優先度 '+esc(get('tier',t.id,baseline(t,'tier')||'B'))+'</span>'+(t.recommendation?.scores?'<span class="badge" title="'+esc(Object.entries(t.recommendation.scores).map(([k,v])=>k+' '+v+'/5').join(' / '))+'">関心スコア '+Object.values(t.recommendation.scores).reduce((a,b)=>a+b,0)+'/'+(Object.keys(t.recommendation.scores).length*5)+'</span>':'')+'</div></div></div>';
      if(collisions.length)html+='<div class="warning">重複：'+collisions.map(x=>esc(x.id)+' '+clash(t,x)+'分').join(' / ')+'</div>';
      if(view==='schedule'){const evs=myEvents().filter(ev=>ev.date===t.date&&overlapMin(ev,t)>0);if(evs.length)html+='<div class="warning">自分の予定と重複：'+evs.map(ev=>esc(ev.title)).join(' / ')+'</div>';if(outsideTrip(t.date,start(t),end(t)))html+='<div class="warning">到着前・出発後の予定です</div>'}
      if(t.source?.status!=='verified')html+=reviewMark(t);
      html+=openId===t.id?panel(t):abstractDetails(t);html+='</article>';previous=t;
    }
    if(!rows.length)html+='<div class="empty">条件に合う演題はありません</div>';
    if(rows.length>limit)html+=button('more','さらに60件表示');$('#content').innerHTML=html;
  }
  // Posters in one poster session share the whole slot and are visited freely, so they do not clash with each other.
  function clash(a,b){return ptypeOf(a)==='poster'&&ptypeOf(b)==='poster'&&a.sessionId===b.sessionId?0:C.overlaps(a,b,engine)}
  // AI poster ranking from schedule.flexibleBlocks. Adding to the plan is always the user's own click.
  function posterPlanHTML(){
    const blocks=(ANALYSIS.schedule?.flexibleBlocks||[]).filter(b=>(day==='all'||b.date===day)&&(b.priorityIds?.length||b.additionalIds?.length));
    if(!blocks.length)return '';
    return '<details class="goals poster-plan" open><summary>ポスター選定：AIの優先順位案（自分の聴講予定とは別）</summary><p class="meta">順位はAIの提案です。行ってみたいポスターを「✓ 聴講予定」に追加すると、下の一覧に自分の予定として表示されます。</p>'+blocks.map(b=>{
      const ids=[...(b.priorityIds||[]).map(id=>[id,'優先']),...(b.additionalIds||[]).map(id=>[id,'時間があれば'])].filter(([id])=>talkMap.has(id));
      const planned=DATA.talks.filter(t=>t.sessionId===(b.sessionId||talkMap.get(ids[0]?.[0])?.sessionId)&&flag('planned',t.id)).length;
      return '<div class="poster-block"><h3>'+esc(b.date+' '+b.start+'–'+b.end+' '+b.title)+'</h3><p class="meta">'+esc(b.note||'')+' / この枠で聴講予定のポスター：'+planned+'件</p><ol class="poster-rank">'+ids.map(([id,label])=>{const t=talkMap.get(id),p=prepMap.get(id);return '<li><div><span class="code">'+esc(id)+'</span> <span class="badge">'+label+'</span>'+posterVisitBadge(id)+(p?.priorityLabel?'<span class="badge">'+esc(p.priorityLabel)+'</span>':'')+(flag('attention',id)?'<span class="badge">★ 注目</span>':'')+'</div><div>'+esc(t.title)+'</div>'+(p?.summary?'<div class="meta">'+esc(p.summary)+'</div>':'')+abstractDetails(t)+'<div class="actions">'+button('flag','✓ 聴講予定',id,'data-kind="planned" aria-pressed="'+!!flag('planned',id)+'"')+button('open','要旨・メモを開く',id)+'</div></li>'}).join('')+'</ol></div>'}).join('')+'</details>';
  }
  // Unverified sources get a quiet per-card mark; the explanation is shown once above the list.
  function reviewMark(t){const src=t.source||{},label=(src.status==='inferred'?'推定値を含む':'原本未照合')+(src.timeStatus==='verified'?' · 時刻は照合済み':'');return '<div class="meta review-mark" title="'+esc((src.reviewNotes||[]).join(' / ')||src.status||'出典未確認')+'">'+label+'</div>'}
  function panel(t){
    const title=get('focus',t.id,baseline(t,'focus')),q=get('question',t.id,baseline(t,'question'));
    const rec=recMap.get(t.id);const reasons=rec?.reasons?'<div class="meta">AI推薦理由：'+esc(Object.entries(rec.reasons).filter(([,v])=>v).map(([k,v])=>({direct:'直接関連',method:'方法論',career:'キャリア'})[k]+': '+v).join(' / '))+'</div>':'';
    const picked=picksFor(t.id),pickText=picked?'<div class="meta">追加候補：'+esc(picked.map(x=>x.set+(x.tier?'（'+x.tier+'）':'')+(x.reason?'：'+x.reason:'')).join(' / '))+'</div>':'';
    return flags(t)+reasons+pickText+(prepMap.has(t.id)?'<details open><summary>短い予習</summary>'+prepBody(prepMap.get(t.id),t)+'</details>':'')+'<div class="actions">'+pdfLink(t.source?.pdfPage,'要旨PDF p.'+t.source?.pdfPage)+(t.source?.printedPage?' / 冊子 '+esc(t.source.printedPage):'')+button('session','このセッションの全演題',t.id)+button('maps','会場図',t.roomId)+'</div><div class="actions">'+button('edit-time','開始・終了時刻を編集',t.id)+'<label>優先度 <select data-tier="'+esc(t.id)+'">'+['S','A','B','C'].map(k=>'<option '+(get('tier',t.id,baseline(t,'tier')||'B')===k?'selected':'')+'>'+k+'</option>').join('')+'</select></label></div><div class="field-body"><b>注目ポイント</b> '+button('edit-focus','編集',t.id)+'<div class="focus">'+esc(title||'未入力')+'</div></div><div class="field-body"><b>質問案</b> '+button('edit-question','編集',t.id)+'<div class="focus">'+esc(q||'未入力')+'</div></div>'+abstractDetails(t,'要旨全文を開く / 閉じる')+'<div class="actions">'+button('prep','3分予習をコピー',t.id)+button('post','発表後整理をコピー',t.id)+'</div><div>'+noteList(t.id).map(noteHTML).join('')+'</div>'+noteForm(t.id)+relatedHTML(t);
  }
  function noteHTML(n){return '<div class="note '+(n.conflict?'conflict':'')+'">'+(n.conflict?'<span class="badge">競合版・内容を確認</span>':'')+(n.tag?'<span class="badge">'+esc(n.tag)+'</span>':'')+(n.kind==='free'?'<div class="free-title">'+esc(n.title||'無題')+'</div><div class="meta">'+esc(n.date||'日付なし')+'</div>':'')+noteBody(n.text)+'<div class="actions">'+button('edit-note','編集',n.id)+button('delete-note','削除',n.id)+'</div></div>'}
  function noteBody(text){const parts=sections(text);if(!parts.some(p=>p.tag))return '<div>'+esc(text)+'</div>';return parts.map(p=>'<div class="note-section">'+(p.tag?'<span class="badge">'+esc(p.tag)+'</span>':'')+'<div>'+esc(p.body)+'</div></div>').join('')}
  // Stored as the existing prompt register so saved JSON stays readable by older builds.
  function noteTemplate(){return get('prompt','noteTemplate',DEFAULT_NOTE_TEMPLATE)}
  function tagTools(){return '<div class="actions tag-tools">'+button('insert-template','テンプレート')+tagList().map(t=>button('insert-tag','【'+esc(t)+'】','','data-tag="'+esc(t)+'"')).join('')+button('add-tag','＋タグ')+'</div>'}
  const NOTE_HINT='上のボタンで【目的】などの見出しを挿入（#目的 でも可）。1つのメモ内をタグ分けできます。Ctrl/⌘+Enterで保存';
  function noteForm(id){const draft=drafts[id]||{};return '<form data-form="new-note" data-id="'+esc(id)+'"><label>聴きながらのメモ</label>'+tagTools()+'<textarea name="text" placeholder="タグなしでそのまま書けます。'+NOTE_HINT+'">'+esc(draft.text||'')+'</textarea><button class="primary">メモを追加</button></form>'}
  function renderFree(){const d=drafts.free||{};$('#content').innerHTML='<h2>自由メモ</h2><form data-form="free"><label>タイトル<input name="title" value="'+esc(d.title||'')+'"></label><label>日付<select name="date"><option value="">選択なし</option>'+CONF.dates.map(x=>'<option '+((d.date??'')===x?'selected':'')+'>'+x+'</option>').join('')+'</select></label><label>メモ</label>'+tagTools()+'<textarea name="text" placeholder="演題に紐づかないメモ。'+NOTE_HINT+'">'+esc(d.text||'')+'</textarea><button class="primary">自由メモを保存</button></form>'+allNotes().filter(n=>n.kind==='free').map(noteHTML).join('')}
  function prompt(k){return get('prompt',k,DEFAULT_PROMPTS[k])}
  // Dashboard: the user's own purpose and progress. Counts come from user state, never from AI proposals.
  const EXPORT_KEY='cn.lastExport.'+CONF.id,FOLLOW_GROUPS=[['要フォロー',['要フォロー']],['疑問・質問',['疑問','Q&A']]];
  function followItems(tags){const out=[],seen=new Set();for(const n of allNotes()){const parts=sections(n.text),hits=parts.filter(p=>tags.includes(p.tag)).map(p=>p.body);if(tags.includes(n.tag)&&!parts.some(p=>p.tag))hits.push(n.text.trim());for(const body of hits){const key=n.noteId+'\u0000'+body;if(body&&!seen.has(key)){seen.add(key);out.push({n,body})}}}return out.reverse()}
  function followHTML(item){const t=talkMap.get(item.n.talkId),label=t?t.id+' '+t.title:(item.n.title||'自由メモ');const body=item.body.length>140?item.body.slice(0,140)+'…':item.body;return '<li><div class="meta">'+esc(label)+'</div><div class="follow-body">'+esc(body)+'</div>'+(t?button('open','開く',t.id):'<button data-view="free">自由メモへ</button>')+'</li>'}
  function upcomingPlans(){const n=now();return DATA.talks.filter(t=>flag('planned',t.id)&&(t.date>n.date||t.date===n.date&&(C.minute(end(t))??C.minute(start(t))??0)>n.minute)).sort(sortTalks).slice(0,5)}
  function lastExportHTML(){let at='';try{at=localStorage.getItem(EXPORT_KEY)||''}catch(e){}const d=at?new Date(at):null;
    if(!d||isNaN(d))return '<p class="warning">この端末ではまだJSONを書き出していません。メモと選択のバックアップにJSONを書き出してください。</p>';
    const p=n=>String(n).padStart(2,'0'),label=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
    return '<p class="'+(Date.now()-d>864e5?'warning':'meta')+'">この端末の最終JSON書き出し：'+esc(label)+'</p>'}
  function renderDashboard(){
    const n=now(),dayIndex=CONF.dates.indexOf(n.date),notes=allNotes(),count=k=>DATA.talks.filter(t=>flag(k,t.id)).length;
    const planned=DATA.talks.filter(t=>flag('planned',t.id)),read=prepCards.filter(p=>get('preparation',p.presentationId,'unread')!=='unread').length;
    const goals=INTEREST.goals||CONF.goals||[],purpose=get('goal','purpose','');
    const tiles=[...(prepCards.length?[['予習',read+' / '+prepCards.length]]:[]),['聴講予定',planned.length+'件'+(hasTypes?'（ポスター '+planned.filter(t=>ptypeOf(t)==='poster').length+'）':'')],['聴講済み',count('done')+'件'],['★ 注目',count('attention')+'件'],['メモ','講演 '+notes.filter(x=>x.kind==='talk').length+' / 自由 '+notes.filter(x=>x.kind==='free').length]];
    const next=upcomingPlans();
    let html='<section class="prep-intro"><div class="eyebrow">DASHBOARD</div><h2>'+esc(n.date)+(dayIndex>=0?' · 会期'+(dayIndex+1)+'日目':'')+'</h2><div class="dash-tiles">'+tiles.map(([k,v])=>'<div class="tile"><div class="meta">'+esc(k)+'</div><b>'+esc(v)+'</b></div>').join('')+'</div></section>';
    html+='<article class="card"><h3>参加目的</h3><textarea data-goal="purpose" placeholder="この学会で得たいこと、会いたい人、持ち帰りたいことなど">'+esc(purpose)+'</textarea>'+(goals.length&&!purpose?'<div class="actions">'+button('purpose-draft','登録済みの目標から下書き')+'</div>':'')+'</article>';
    if(goals.length)html+='<article class="card"><h3>目標の進捗</h3>'+goals.map((g,i)=>'<label>'+esc(g)+' <input class="inline-field" type="number" min="0" data-goal="'+i+'" value="'+esc(get('goal',String(i),'0'))+'" aria-label="目標の進捗"></label>').join('')+'</article>';
    html+='<article class="card"><h3>次の聴講予定</h3>'+(next.length?next.map(t=>'<div class="session-row">'+esc(t.date.slice(5)+' '+range(t))+' '+button('open',esc(t.id+' '+t.title),t.id)+'</div>').join(''):'<p class="meta">これからの聴講予定はありません。「聴講予定」で追加できます。</p>')+'<div class="actions"><button data-view="schedule">聴講予定を開く</button>'+button('now','今の発表へ')+'</div></article>';
    html+=FOLLOW_GROUPS.map(([label,tags])=>{const items=followItems(tags);return '<article class="card"><h3>'+esc(label)+'（'+items.length+'）</h3>'+(items.length?'<ul class="follow-list">'+items.slice(0,20).map(followHTML).join('')+'</ul>'+(items.length>20?'<p class="meta">新しい20件を表示</p>':''):'<p class="meta">メモ内の【'+esc(tags.join('】【'))+'】の見出しがここに集まります。</p>')+'</article>'}).join('');
    html+='<article class="card"><h3>バックアップ</h3>'+storageWarnings()+folderNoticeHTML()+lastExportHTML()+'<div class="actions">'+button('json','JSONを書き出し')+button('markdown','Markdown保存')+button('handoff-show','選択をコード・QRで移す')+'</div></article>';
    $('#content').innerHTML=html;
  }
  function renderSettings(){
    $('#content').innerHTML='<h2>設定</h2>'+'<article class="card"><h3>メモのテンプレート</h3><p class="meta">メモ欄の「テンプレート」で挿入される見出しです。【見出し】で始まる行が1つのメモ内の区切りになり、空の見出しは保存時に省きます。</p><textarea data-note-template="1">'+esc(noteTemplate())+'</textarea><div class="actions">'+button('template-reset','既定に戻す')+'</div><h3>タグボタン</h3><p class="meta">1行に1つ。メモ欄の「＋タグ」でも追加できます。並び順がボタンの順になります。</p><textarea data-note-tags="1">'+esc(tagList().join('\n'))+'</textarea><div class="actions">'+button('tags-reset','タグを既定に戻す')+'</div></article>';
  }
  function renderAI(){
    $('#content').innerHTML='<h2>AI連携</h2><p>編集した文面が各演題のコピーボタンに反映されます。「デフォルトに設定」で戻り先を保存できます。</p>'+Object.entries({prep:'3分予習',post:'発表後整理',day:'日報',final:'学会後整理'}).map(([k,label])=>'<article class="card"><h3>'+label+'</h3><textarea data-prompt="'+k+'">'+esc(prompt(k))+'</textarea><div class="actions">'+button('prompt-default','デフォルトに設定',k)+button('prompt-reset','デフォルトに戻す',k)+button('prompt-copy','コピー',k)+'</div></article>').join('')+'<details><summary>差し込みタグ</summary><p>{{演題番号}} {{演題名}} {{日時}} {{会場}} {{著者一覧}} {{研究関心}} {{要旨ページ}} {{要旨本文}} {{注目ポイント}} {{質問案}} {{ラフメモ}} / 日報：{{日付}} {{メモ}} / 学会後：{{全メモ}}</p></details>'+picksCardHTML();
  }
  function values(t){return {'演題番号':t.id,'演題名':t.title,'日時':t.date+' '+range(t),'会場':room(t),'著者一覧':t.authors.map(a=>(a.presenting?'○':'')+a.name+(a.affiliation?'（'+a.affiliation+'）':'')).join('、'),'研究関心':INTEREST.profile||CONF.profile||'','要旨ページ':t.source?.pdfPage?'PDF p.'+t.source.pdfPage:'未確認','要旨本文':t.abstract||'本文未収録','注目ポイント':get('focus',t.id,baseline(t,'focus')),'質問案':get('question',t.id,baseline(t,'question')),'ラフメモ':noteList(t.id).map(n=>(n.tag?'['+n.tag+'] ':'')+n.text).join('\n\n')}}
  // The Clipboard API exists only in secure contexts; pages handed over by mobile apps (content://) are not.
  // Fall back to a selectable hidden field (mobile needs setSelectionRange), then to a dialog for manual copying.
  function execCopy(text){const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';document.body.append(ta);let ok=false;try{ta.focus?.();ta.select();ta.setSelectionRange?.(0,text.length);ok=document.execCommand('copy')}catch(e){}ta.remove();return ok}
  async function copy(text){
    if(window.isSecureContext!==false&&navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);toast('コピーしました');return}catch(e){}}
    if(execCopy(text)){toast('コピーしました');return}
    showDialog('コピー用テキスト','<p class="meta">この開き方では自動でコピーできませんでした。下の欄を長押しして「すべて選択」→「コピー」してください。</p><textarea readonly class="copy-fallback">'+esc(text)+'</textarea>');
  }
  function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)}
  // Local time in Markdown filenames.
  function fileStamp(d=new Date()){const p=n=>String(n).padStart(2,'0');return d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())+p(d.getSeconds())}
  function markExport(){try{localStorage.setItem(EXPORT_KEY,new Date().toISOString())}catch(e){}if(view==='dashboard')render()}
  function payload(){return {exportedAt:new Date().toISOString(),state:engine.state}}
  async function exportJSON(share=false){const snapshot=payload(),text=JSON.stringify(snapshot,null,2),name='cn-state.'+CONF.id+'.'+snapshot.exportedAt.replace(/[:.]/g,'-')+'.export-'+C.uid().slice(0,6)+'.json';
    if(share&&typeof File!=='undefined'&&navigator.canShare){const file=new File([text],name,{type:'application/json'});if(navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:'学会メモJSON'});markExport();return}catch(e){if(e.name==='AbortError')return}}}
    download(name,text,'application/json');markExport();toast('JSONを保存しました。OneDriveの受け渡しフォルダへ移動してください');
  }
  function editingActive(){return !!editing||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)}
  async function readJSON(file){if(file.size>MAX_BYTES)throw Error('JSONは20MB以内にしてください');const raw=await file.text(),p=JSON.parse(raw);C.validateState(p.state||p,CONF.id);return {p,raw}}
  async function importJSON(files){if(editing){toast('編集中の内容を保存・キャンセルしてから取り込んでください');return}let good=0,changed=0;const errors=[];
    for(const f of files)try{const {p}=await readJSON(f);changed+=engine.merge(p);good++}catch(e){errors.push(f.name+'：'+e.message)}
    localSave();render();alert(good+'件を取り込み、'+changed+'件の操作を反映しました。'+(errors.length?'\n'+errors.join('\n'):''));
  }
  function showSession(id){const t=talkMap.get(id),s=sessionMap.get(t.sessionId);showDialog(s.title+' / '+s.date+' '+s.start+'–'+(s.end||'未確認'),'<p>'+esc(room(t))+' '+pdfLink(s.source?.pdfPage,'公式プログラムPDF')+'</p>'+button('scope','この枠の全演題',s.id)+DATA.talks.filter(x=>x.sessionId===s.id).sort(sortTalks).map(x=>'<div class="session-row '+(current(x)?'current':'')+'">'+esc(range(x))+' '+button('session-talk',esc(x.id+' '+x.title),x.id)+'</div>').join(''))}
  function showAssets(roomId=''){const r=roomMap.get(roomId);let list=DATA.assets||[];if(r?.mapId)list=[...list.filter(a=>a.id===r.mapId),...list.filter(a=>a.id!==r.mapId)];showDialog('会場図・タイムテーブル',list.length?list.map(a=>'<details '+(r?.mapId===a.id?'open':'')+'><summary>'+esc(a.label)+'</summary>'+pdfLink(a.source?.pdfPage,'PDFで開く')+(a.image?'<p><img class="asset" loading="lazy" decoding="async" src="'+esc(a.image)+'" alt="'+esc(a.label)+'"></p>':'<p>画像未収録。原本PDFを確認してください。</p>')+'</details>').join(''):'<p>会場図・タイムテーブルは未収録です。</p>')}
  function openTalk(id){if(openId===id){openId='';render();return}const t=talkMap.get(id);if(!t)return;if(day!=='all')day=t.date;if(ptype!=='all'&&ptypeOf(t)!==ptype)ptype='all';if(topicId&&!topicById.get(topicId)?.presentationIds.includes(id))topicId='';openId=id;forcedId=id;if(!['talks','schedule'].includes(view))view='talks';if(session&&session!==t.sessionId)session='';render();requestAnimationFrame(()=>document.querySelector('[data-talk="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'start',behavior:'smooth'}))}
  function showNow(){const n=now();showDialog('進行中・次の発表 / '+n.date+' '+n.time,'<div class="tools"><select id="nowBookmark"><option value="all">全演題</option><option value="recommended">AIおすすめ</option><option value="attention">注目</option><option value="planned">聴講予定</option><option value="either">注目 または 聴講予定</option></select><select id="nowRoom"><option value="">全会場</option>'+DATA.rooms.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.label)+'</option>').join('')+'</select>'+button('now-refresh','更新')+'</div><div id="nowRows"></div>');renderNow()}
  function renderNow(){const n=now(),k=$('#nowBookmark').value,r=$('#nowRoom').value;let rows=DATA.talks.filter(t=>t.date===n.date&&(!r||t.roomId===r)&&match(t,k)&&current(t,n));let label='進行中';if(!rows.length){label='今後の発表';rows=DATA.talks.filter(t=>t.date===n.date&&(!r||t.roomId===r)&&match(t,k)&&C.minute(start(t))>=n.minute).sort(sortTalks).slice(0,25)}$('#nowRows').innerHTML='<h3>'+label+'</h3>'+(rows.length?rows.map(t=>'<div class="session-row">'+esc(range(t)+' '+room(t))+' '+button('now-open',esc(t.id+' '+t.title),t.id)+button('session','このセッション',t.id)+'</div>').join(''):'<p>条件に合う発表はありません。学会日程：'+esc(CONF.dates.join('、'))+'</p>')}
  function showEdit(type,id){editing={type,id};let html='';const t=talkMap.get(id),n=engine.state.operations[id];
    if(type==='time')html='<div class="form-grid"><label>開始<input name="start" type="time" required value="'+esc(start(t))+'"></label><label>終了（未確認なら空欄）<input name="end" type="time" value="'+esc(end(t))+'"></label></div>';
    else if(type==='note')html=(n.kind==='free'?'<label>タイトル<input name="title" value="'+esc(n.title)+'"></label>':'')+tagTools()+'<textarea name="text" required>'+esc(n.tag?'【'+n.tag+'】\n'+n.text:n.text)+'</textarea>';
    else html='<textarea name="text">'+esc(get(type,id,baseline(t,type)))+'</textarea>';
    const draftKey='edit:'+type+':'+id;const draft=drafts[draftKey];
    showDialog(({time:'発表時刻',note:'コメント・タグ',focus:'注目ポイント',question:'質問案'})[type]+'を編集','<form data-form="edit">'+html+'<div class="actions"><button class="primary">保存</button>'+button('cancel-edit','キャンセル')+'</div></form>');
    if(draft)for(const [key,val] of Object.entries(draft)){const input=$('#dialogBody').querySelector('[name="'+key+'"]');if(input)input.value=val}growAll();
  }
  function renderSync(){const compatible=typeof window.showDirectoryPicker==='function';$('#content').innerHTML='<h2>保存・受け渡し</h2><p>注目・聴講予定の追加と解除は、各演題への新しい操作を採用します。コメントの編集は履歴を保存し、同時編集で内容が分かれた場合は両方を残します。</p><article class="card"><h3>この端末の保存</h3>'+storageRisks.map(r=>'<p class="warning">'+esc(r)+'</p>').join('')+'<p class="meta">ブラウザ内の保存：'+esc(persistLabel)+'</p><div class="actions">'+button('persist','消去されにくくするよう依頼')+'</div><p class="meta">ブラウザ内の保存は、容量不足や閲覧データの削除で消えることがあります。定期的にJSONを書き出してください。</p></article><article class="card"><h3>選択だけを短いコード・QRで移す</h3><p>★注目・聴講予定・聴講済み・見送り・予習状況・優先度を短い文字列（コード）にして、別の端末へ移します。両方の端末で同じ演題を変えた場合は、新しい操作が残ります。</p><p class="meta">ポスターの訪問スタイル、メモ本文、編集した時刻・注目ポイント・質問案、交流候補、設定は含みません。これらはJSONで受け渡してください。</p><div class="actions">'+button('handoff-show','この端末のコードとQRを表示')+'</div><label>受け取ったコード<textarea id="handoffInput" class="handoff-code" placeholder="CN2: で始まるコードを貼り付け">'+esc(handoffDraft)+'</textarea></label><div class="actions">'+button('handoff-check','内容を確認')+'</div></article><article class="card"><h3>PC：OneDriveのローカルフォルダ</h3><p>Chrome／Edgeで、PCに同期済みのOneDriveフォルダを選び、読み書きを許可します。HTMLを開いている間に、保存後約1.5秒で書き込み、約10秒ごとに読み込みます。</p><div class="actions">'+button('connect',compatible?'フォルダを選択':'自動連携はこのブラウザでは利用できません','',''+(!compatible?'disabled':''))+(remembered&&!folder?button('resume','前回のフォルダへ再接続'):'')+button('cycle','今すぐ保存・読み込み','',folder?'':'disabled')+button('disconnect','連携を停止')+'</div>'+(connectProblem&&!folder?'<p class="warning">前回の接続：'+esc(connectProblem)+'<br><span class="meta">'+esc(connectDetail)+'</span> '+button('connect-help','詳しく見る')+'</p>':'')+'<div id="syncStatus" class="focus"></div>'+peerListHTML()+'<p class="meta">フォルダ：'+esc(folder?.name||remembered?.name||'未選択')+'<br>保存先：'+esc(selfName)+'</p><p>フォルダ保存とOneDriveへの転送完了は別です。端末を切り替える前にOneDrive側の同期完了を確認してください。ページを閉じると連携は止まります。</p></article><article class="card"><h3>iPhone／iPad：JSONを手動で受け渡し</h3><p>OneDriveアプリにログインし、「ファイル」アプリでOneDriveを有効にします。入力可能なブラウザ環境でHTMLを開き、JSONを同じフォルダへ保存・取り込みします。ファイルアプリのHTMLプレビューでは入力できない場合があります。</p><div class="actions">'+button('share-json','JSONを共有・ファイルに保存')+button('json','JSONを書き出し')+'<label><input id="importJSON" type="file" multiple accept="application/json,.json">JSONを取り込み・マージ</label></div></article><p class="warning">PDF・要旨・作成したHTML・メモJSONは個人用です。公開リポジトリやGitHubのIssueへ貼り付けないでください。</p>'}
  async function accessDB(mode,value){if(typeof indexedDB==='undefined')return null;return new Promise(resolve=>{const req=indexedDB.open('conference-navigator-access',1);req.onupgradeneeded=()=>req.result.createObjectStore('folders');req.onerror=()=>resolve(null);req.onsuccess=()=>{const db=req.result;try{const tx=db.transaction('folders',mode==='get'?'readonly':'readwrite'),store=tx.objectStore('folders');let val=null;if(mode==='get'){const r=store.get(CONF.id);r.onsuccess=()=>val=r.result}else if(value)store.put(value,CONF.id);else store.delete(CONF.id);tx.oncomplete=()=>{db.close();resolve(val)};tx.onerror=tx.onabort=()=>{db.close();resolve(null)}}catch(e){db.close();resolve(null)}}})}
  async function beginFolder(handle){epoch++;folder=remembered=handle;seen.clear();peers.clear();dirty=true;syncError='';await accessDB('set',handle);await cycle(true);if(['sync','dashboard'].includes(view))render()}
  function scheduleSave(){if(!folder)return;clearTimeout(folderTimer);folderTimer=setTimeout(()=>cycle(),1500)}
  // Connecting a folder takes two steps so each browser prompt follows a click of its own: choose the folder (read),
  // then press "保存を許可する" to ask for write permission. When a step fails, the dialog names the step and the
  // browser's own answer, because a blocked prompt and a cancelled one both come back as AbortError.
  let connectProblem='',connectDetail='',pendingHandle=null;
  const STAGES={pick:'フォルダの選択',write:'保存（書き込み）の許可',resume:'再接続の許可'};
  function explainConnect(e,stage='pick'){
    const name=e?.name||'',blocked=['NotAllowedError','SecurityError'].includes(name),aborted=name==='AbortError'||name==='NotGranted';
    connectDetail=STAGES[stage]+'で、ブラウザの返答：'+(name==='NotGranted'?'許可されませんでした（denied）':name+(e?.message?'：'+e.message:''));
    connectProblem=stage==='pick'&&aborted?'フォルダの選択が完了しませんでした。':blocked?'ブラウザまたは管理者の設定で、フォルダへの書き込みが止められました。':aborted?'フォルダへの保存（書き込み）が許可されませんでした。':'フォルダを接続できませんでした。';
    const settings='<p>確認が表示されないまま失敗する場合は、ブラウザの設定で止められている可能性があります。Edge は <span class="code">edge://settings/content/fileEditing</span>、Chrome は <span class="code">chrome://settings/content/fileEditing</span>（設定 → サイトのアクセス許可 → ファイルの編集）で「確認する」になっているか、下の「ブロック」一覧にファイル（file:///）が入っていないかを確認してください。大学・会社などの管理下のPCでは、<span class="code">edge://policy</span> に FileSystemWrite を含む項目があれば管理者が禁止しています。</p>';
    const how=stage==='pick'&&aborted?'<ol><li>「フォルダを選択」を押し、連携するフォルダを開いた状態で<b>「フォルダーの選択」</b>を押します。</li><li>「ファイルの表示を許可しますか？」などの確認が出たら、許可します。</li></ol><p class="meta">「ドキュメント」「ダウンロード」「デスクトップ」そのものは選べないので、その中のフォルダを選んでください。</p>'+settings
      :aborted||blocked?'<p>「保存を許可する」を押したあとに出る「ファイルの編集を許可しますか？」で、<b>「編集を許可する」</b>を押してください。</p>'+settings:'';
    showDialog('フォルダを接続できませんでした','<p class="warning">'+esc(connectProblem)+'</p>'+how+'<p class="meta">'+esc(connectDetail)+'</p><p class="meta">フォルダ連携が使えなくても、「JSONを書き出し」とJSONの取り込み、選択だけなら短いコード・QRで受け渡せます。</p>');
    status();if(view==='sync')renderSync();
  }
  async function connect(){let handle;try{handle=await window.showDirectoryPicker({mode:'read',id:'conference-navigator'})}catch(e){explainConnect(e,'pick');return}
    let state='prompt';try{state=await handle.queryPermission?.({mode:'readwrite'})||'granted'}catch(e){}
    if(state==='granted'){await linkFolder(handle);return}
    pendingHandle=handle;
    showDialog('保存の許可','<p>フォルダ「'+esc(handle.name||'')+'」を選びました。続けて、このフォルダへの保存を許可してください。</p><div class="actions">'+button('grant-write','保存を許可する','','class="primary"')+'</div><p class="meta">押すと、ブラウザが「ファイルの編集を許可しますか？」と確認します。「編集を許可する」を押すと連携が始まります。</p>');
  }
  async function grantWrite(){const handle=pendingHandle;if(!handle)return;
    try{const r=await handle.requestPermission({mode:'readwrite'});if(r!=='granted'){explainConnect({name:'NotGranted'},'write');return}}catch(e){explainConnect(e,'write');return}
    pendingHandle=null;$('#dialog').close();await linkFolder(handle);
  }
  async function linkFolder(handle){connectProblem='';connectDetail='';await beginFolder(handle);if(folder)toast('フォルダ「'+(folder.name||'')+'」と連携しました')}
  async function disconnect(){epoch++;folder=remembered=null;clearTimeout(folderTimer);seen.clear();peers.clear();syncError='';await accessDB('set',null);render()}
  async function cycle(force=false){
    if(!folder||busy)return;const handle=folder,version=epoch;busy=true;syncError='';pendingRead=false;let changed=0;const errors=[];status();
    try{
      if(await handle.queryPermission({mode:'readwrite'})!=='granted'){remembered=handle;folder=null;throw Error('フォルダへのアクセス許可が必要です。再接続してください')}
      const entries=[];for await(const [name,file] of handle.entries())if(file.kind==='file'&&name.startsWith('cn-state.'+CONF.id+'.')&&name.endsWith('.json')&&name!==selfName)entries.push([name,file]);
      entries.sort((a,b)=>a[0].localeCompare(b[0]));
      for(const [name,file] of entries){if(version!==epoch)return;try{const rawFile=await file.getFile();if(rawFile.size>MAX_BYTES)throw Error('20MBを超えています');const raw=await rawFile.text();if(version!==epoch)return;peers.set(name,rawFile.lastModified||0);if(seen.get(name)===raw)continue;if(editingActive()){pendingRead=true;continue}const p=JSON.parse(raw);changed+=engine.merge(p);seen.set(name,raw)}catch(e){errors.push(name+'：'+e.message)}}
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
      let added=0;for(const p of planItems)for(const pid of p.kind==='talk'?[p.presentationId]:(p.presentationIds||[]))if(talkMap.has(pid)&&!Object.hasOwn(engine.state.registers,'planned:'+pid)){engine.set('planned',pid,true);added++}
      localSave();render();toast(added+'件を追加しました。既存の予定・解除履歴は維持しました');
    }
    else if(a==='prep-scope'){prepScope=id;render()}
    else if(a==='prep-unread'){prepUnread=!prepUnread;render()}
    else if(a==='contact-note'){const person=contacts().find(p=>p.id===id);if(!person)return;if(drafts.free?.text||drafts.free?.title){toast('入力途中の自由メモがあります。先に保存してください')}else{drafts.free={title:person.name+'さんとの会話',date:'',text:'【要フォロー】\n'};saveDrafts()}view='free';render()}
    else if(a==='open')openTalk(id);
    else if(a==='poster-visit'&&POSTERS.has(id)&&Object.hasOwn(POSTER_VISIT_LABELS,b.dataset.visit)){
      const visit=b.dataset.visit;
      update('prompt','posterVisit.'+id,posterVisit(id)===visit?'':visit);
      render();
      $('[data-action="poster-visit"][data-id="'+CSS.escape(id)+'"][data-visit="'+visit+'"]')?.focus({preventScroll:true});
    }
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
    else if(a==='insert-tag'||a==='insert-template'){const ta=b.closest?.('form')?.querySelector('textarea');if(ta)insertText(ta,a==='insert-template'?noteTemplate():'【'+b.dataset.tag+'】')}
    else if(a==='add-tag'){const name=cleanTag(window.prompt?.('追加するタグ名（20字以内）'));if(!name)return;if(!tagList().includes(name))update('prompt','noteTags',[...tagList(),name].join('\n'));const ta=b.closest?.('form')?.querySelector('textarea');if(ta)insertText(ta,'【'+name+'】');document.querySelectorAll('.tag-tools').forEach(el=>el.outerHTML=tagTools());toast('タグ「'+name+'」を追加しました')}
    else if(a==='tags-reset'){update('prompt','noteTags','');render()}
    else if(a==='purpose-draft'){update('goal','purpose',(INTEREST.goals||CONF.goals||[]).map(g=>'・'+g).join('\n'));render()}
    else if(a==='add-person')showPersonForm();
    else if(a==='edit-person')showPersonForm(id);
    else if(a==='delete-person'){const person=contacts().find(p=>p.id===id);if(person&&confirm(person.name+'さんを交流候補から削除しますか？'+(person.source==='ai'?'\n（AI候補は「削除したAI候補」から元に戻せます）':'')))update('prompt','contact.'+id,JSON.stringify({deleted:true}));render()}
    else if(a==='restore-person'){update('prompt','contact.'+id,'');render()}
    else if(a==='template-reset'){update('prompt','noteTemplate',DEFAULT_NOTE_TEMPLATE);render()}
    else if(a==='prompt-copy'){const vals={'日付':day==='all'?'全日程':day,'メモ':C.markdown(DATA,engine,day),'全メモ':C.markdown(DATA,engine)};copy(C.interpolate(prompt(id),vals))}
    else if(a==='markdown')download(CONF.id+'-notes-'+fileStamp()+'.md',C.markdown(DATA,engine),'text/markdown;charset=utf-8');
    else if(a==='json')await exportJSON();else if(a==='share-json')await exportJSON(true);
    else if(a==='handoff-show')showHandoff();else if(a==='handoff-copy')await copy(handoffCode);else if(a==='handoff-check')checkHandoff();else if(a==='handoff-apply')applyHandoff();
    else if(a==='persist')await requestPersist(true);
    else if(a==='add-event')showEventForm();else if(a==='edit-event')showEventForm(id);else if(a==='edit-trip')showTripForm();
    else if(a==='delete-event'){const ev=myEvents().find(e=>e.id===id);if(ev&&confirm('「'+ev.title+'」を削除しますか？')){update('prompt','event.'+id,JSON.stringify({deleted:true}));render()}}
    else if(a==='person-event'){const p=contacts().find(x=>x.id===id);if(p)showEventForm('',{title:p.name+'さんと会う',contactId:p.id,note:p.opportunity||''})}
    else if(a==='plan-sheet'){view='sheet';render()}else if(a==='print-plan'){if(typeof window.print==='function')window.print();else toast('このブラウザでは印刷できません')}
    else if(a==='picks-prompt')await copy(picksPrompt());
    else if(a==='picks-import'){let r;try{r=parsePicks($('#picksInput').value)}catch(err){toast(err.message);return}if(!confirm('「'+r.title+'」の候補 '+r.items.length+'件を取り込みますか？'+(r.unknown.length?'\nこの学会にない番号 '+r.unknown.length+'件は除外します：'+r.unknown.slice(0,10).join(' '):'')))return;update('prompt','picks.p-'+C.uid().replace(/[^\w-]/g,'').slice(0,10),JSON.stringify({title:r.title,items:r.items,importedAt:new Date().toISOString()}));$('#picksInput').value='';render();toast(r.items.length+'件の候補を取り込みました。「分類」の「追加の候補」で一覧できます')}
    else if(a==='picks-delete'){const s=pickSets().find(x=>x.id===id);if(s&&confirm('取り込んだ候補「'+s.title+'」を削除しますか？')){update('prompt','picks.'+id,'');render()}}
    else if(a==='topic-open'){topicId=id;view='talks';day='all';bookmark='all';session='';query='';$('#search').value='';limit=60;forcedId='';openId='';render()}else if(a==='clear-topic'){topicId='';render()}
    else if(a==='now')showNow();else if(a==='now-refresh')renderNow();else if(a==='now-open'){$('#dialog').close();openId='';openTalk(id)}
    else if(a==='connect-help')showDialog('フォルダを接続できませんでした','<p class="warning">'+esc(connectProblem)+'</p><p class="meta">'+esc(connectDetail)+'</p><p>もう一度「フォルダを選択」を押すと、手順と対処を表示します。</p>');
    else if(a==='connect')await connect();else if(a==='cycle')await cycle(true);else if(a==='disconnect')await disconnect();else if(a==='resume'){try{if(!remembered)return;if(await remembered.requestPermission({mode:'readwrite'})==='granted'){connectProblem='';connectDetail='';await beginFolder(remembered);toast('フォルダ「'+(folder?.name||'')+'」に再接続しました')}else explainConnect({name:'NotGranted'},'resume')}catch(err){explainConnect(err,'resume')}}
    else if(a==='grant-write')await grantWrite();
  });
  document.addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;view=b.dataset.view;forcedId='';limit=60;render()});
  document.addEventListener('submit',e=>{const f=e.target;if(!f.dataset.form)return;e.preventDefault();submitForm(f)});
  // Ctrl/Cmd+Enter saves the form being typed in (not while an IME is composing).
  document.addEventListener('keydown',e=>{if(e.key!=='Enter'||!(e.ctrlKey||e.metaKey)||e.isComposing)return;const f=e.target.closest?.('form[data-form]');if(!f)return;e.preventDefault();submitForm(f)});
  function submitForm(f){
    const vals=Object.fromEntries(new FormData(f));if(typeof vals.text==='string'&&(['new-note','free'].includes(f.dataset.form)||f.dataset.form==='edit'&&editing?.type==='note'))vals.text=normalizeNote(vals.text);
    if(f.dataset.form==='person'){savePerson(f.dataset.id||'',vals);return}
    if(f.dataset.form==='event'){saveEvent(f.dataset.id||'',vals);return}
    if(f.dataset.form==='trip'){saveTrip(vals);return}
    if(['new-note','free'].includes(f.dataset.form)){if(!vals.text?.trim())return;const id=f.dataset.id;engine.note({kind:id?'talk':'free',talkId:id||'',date:id?talkMap.get(id).date:vals.date,title:vals.title||'',text:vals.text,tag:vals.tag});delete drafts[id||'free'];saveDrafts();localSave();render()}
    else if(f.dataset.form==='edit'&&editing){const {type,id}=editing;
      if(type==='time'){if(C.minute(vals.start)===null||(vals.end&&C.minute(vals.end)<=C.minute(vals.start))){toast('終了時刻は開始より後にしてください');return}update('start',id,vals.start);update('end',id,vals.end)}
      else if(type==='note'){const old=engine.state.operations[id];engine.note({...old,...vals,tag:'',deleted:false},[old.id]);localSave()}
      else update(type,id,vals.text);
      delete drafts['edit:'+type+':'+id];saveDrafts();editing=null;$('#dialog').close();render();toast('更新しました');
    }
  }
  // Inserts at the cursor on its own line; for a template the cursor lands under the first heading.
  function insertText(ta,text){const s=ta.selectionStart??ta.value.length,end=ta.selectionEnd??s,before=ta.value.slice(0,s),lead=before&&!before.endsWith('\n')?'\n':'';ta.value=before+lead+text+ta.value.slice(end);const nl=text.indexOf('\n'),pos=(before+lead).length+(nl>=0?nl+1:text.length);ta.focus?.();ta.setSelectionRange?.(pos,pos);grow(ta);captureDraft(ta)}
  function captureDraft(target){const f=target.closest('form');if(!f)return;const vals=Object.fromEntries(new FormData(f));if(f.dataset.form==='edit'&&editing)drafts['edit:'+editing.type+':'+editing.id]=vals;else if(f.dataset.form==='new-note')drafts[f.dataset.id]=vals;else if(f.dataset.form==='free')drafts.free=vals;saveDrafts()}
  document.addEventListener('input',e=>{grow(e.target);captureDraft(e.target);if(e.target.id==='handoffInput')handoffDraft=e.target.value;if(e.target.id==='search'){query=e.target.value.trim().toLowerCase();clearTimeout(searchTimer);searchTimer=setTimeout(()=>{limit=60;renderTalks();growAll()},180)}if(e.target.dataset.prompt){update('prompt',e.target.dataset.prompt,e.target.value)}if(e.target.dataset.goal)update('goal',e.target.dataset.goal,e.target.value);if(e.target.dataset.noteTemplate)update('prompt','noteTemplate',e.target.value);if(e.target.dataset.noteTags)update('prompt','noteTags',e.target.value)});
  document.addEventListener('change',e=>{captureDraft(e.target);if(e.target.id==='date'){day=e.target.value;session='';openId='';forcedId='';limit=60;render()}else if(e.target.id==='bookmark'){bookmark=e.target.value;forcedId='';render()}else if(e.target.id==='ptype'){ptype=e.target.value;forcedId='';limit=60;render()}else if(e.target.id==='sort'){order=e.target.value;limit=60;render()}else if(e.target.id==='session'){session=e.target.value;forcedId='';limit=60;render()}else if(e.target.dataset.tier){update('tier',e.target.dataset.tier,e.target.value);render()}else if(e.target.id==='importJSON'){importJSON([...e.target.files]);e.target.value=''}else if(e.target.id==='selectPDF'){const file=e.target.files[0];if(!file)return;if(pdfURL)URL.revokeObjectURL(pdfURL);pdfURL=URL.createObjectURL(file);const page=e.target.dataset.page;showDialog('原本PDF','<p><a href="'+esc(pdfURL)+'#page='+page+'" target="_blank" rel="noopener">選択したPDFの '+page+' ページを開く</a></p>')}else if(['nowRoom','nowBookmark'].includes(e.target.id))renderNow()});
  document.addEventListener('change',e=>{if(e.target.dataset.preparation){update('preparation',e.target.dataset.preparation,e.target.value);render()}else if(e.target.id==='prepDate'){prepDay=e.target.value;render()}});
  $('#dialog').addEventListener('cancel',()=>{editing=null});
  window.addEventListener('resize',navSize);
  window.addEventListener('scroll',()=>{clearTimeout(scrollTimer);scrollTimer=setTimeout(saveUI,300)},{passive:true});
  window.addEventListener('beforeunload',e=>{if(folder&&(dirty||busy)){e.preventDefault();e.returnValue=''}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)cycle()});
  setInterval(()=>{const n=now();$('#clock').textContent=n.time;$('#clock').title=CONF.timezone+' / '+n.date},1000);
  setInterval(()=>{if(!document.hidden&&folder)cycle()},10000);
  $('#name').textContent=CONF.name;document.title=CONF.name+' · Conference Navigator';$('#subtitle').textContent=CONF.dates.join(' / ')+' · '+DATA.talks.length+'演題 · '+CONF.timezone+(DATA.build?.builtAt?' · 生成 '+DATA.build.builtAt.slice(0,16).replace('T',' '):'');$('#clock').textContent=now().time;
  $('[data-view="prepare"]').hidden=!prepCards.length;$('[data-view="topics"]').hidden=!TOPICS.length;$('[data-view="networking"]').hidden=false;
  checkStorage();const restoredScroll=restoreUI();render();if(!saved)localSave();booted=true;if(storageRisks.length)toast(storageRisks[0]);
  if(restoredScroll)requestAnimationFrame(()=>requestAnimationFrame(()=>window.scrollTo?.(0,restoredScroll)));
  accessDB('get').then(async h=>{if(h&&!folder){remembered=h;if(await h.queryPermission({mode:'readwrite'})==='granted')await beginFolder(h);else{status();if(['sync','dashboard'].includes(view))render()}}}).catch(()=>{});
})();
