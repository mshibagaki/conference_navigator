/* Integration harness: exercises app events and generated output without claiming
   a real browser/iOS test. DOM geometry and file handles are controlled fakes. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const fixture=require('../examples/synthetic/conference.json');
const root=path.resolve(__dirname,'..');
function boot(folder=null,options={}){
  const elements=new Map(),handlers={},storage=Object.assign(options.state?{'cn.state.synthetic-demo':JSON.stringify(options.state)}:{},options.storage||{}),copied=[],downloads=[];let confirmed=true;
  function element(key=''){
    return {id:key.replace(/^#/,''),innerHTML:'',value:key==='#nowBookmark'?'all':'',textContent:key==='#conference-data'?JSON.stringify(options.data||fixture):'',style:{setProperty(){}},dataset:{},hidden:false,open:false,tagName:'DIV',scrollHeight:180,
      setAttribute(){},closest(){return null},getBoundingClientRect(){return {height:70}},showModal(){this.open=true},close(){this.open=false},scrollIntoView(){},focus(){},select(){},remove(){},append(){},click(){if(this.download)downloads.push(this.download)},querySelector(s){return el(s)},querySelectorAll(){return []},addEventListener(type,fn){(handlers[key+'|'+type]??=[]).push(fn)}};
  }
  function el(key){if(!elements.has(key))elements.set(key,element(key));return elements.get(key)}
  const document={activeElement:null,hidden:false,querySelector:el,getElementById:id=>el('#'+id),querySelectorAll:()=>[],documentElement:element(),body:element(),createElement:()=>element(),execCommand:()=>true,addEventListener(type,fn){(handlers[type]??=[]).push(fn)}};
  const now=Date.parse('2099-06-01T00:16:00Z');class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
  const context={document,window:{addEventListener(){},showDirectoryPicker:folder?async()=>folder:undefined,open(){}},navigator:{clipboard:{writeText:async t=>copied.push(t)}},localStorage:{getItem:k=>storage[k]||null,setItem:(k,v)=>storage[k]=v},crypto:require('node:crypto').webcrypto,Intl,Date:Clock,CSS:{escape:s=>s},Blob,URL:{createObjectURL:()=> 'blob:fake',revokeObjectURL(){}},FormData:class{constructor(f){return Object.entries(f.fields)}},confirm:()=>confirmed,alert(){},requestAnimationFrame:f=>f(),setTimeout:()=>0,clearTimeout(){},setInterval(){},console};
  if(options.navigator)Object.assign(context.navigator,options.navigator);if(options.location)context.location=options.location;if(options.localStorage)context.localStorage=options.localStorage(storage);if(options.picker)context.window.showDirectoryPicker=options.picker;
  vm.createContext(context);vm.runInContext(fs.readFileSync(root+'/web/core.js','utf8'),context);vm.runInContext(fs.readFileSync(root+'/web/qr.js','utf8'),context);vm.runInContext(fs.readFileSync(root+'/web/app.js','utf8'),context);
  async function click(action,id='',extra={}){const b={dataset:{action,id,...extra}};for(const fn of handlers.click||[])await fn({target:{closest:s=>s==='[data-action]'?b:null},preventDefault(){}})}
  async function view(name){const b={dataset:{view:name}};for(const fn of handlers.click||[])await fn({target:{closest:s=>s==='[data-view]'?b:null},preventDefault(){}})}
  function change(id,value){const target=el('#'+id);target.value=value;for(const fn of handlers.change||[])fn({target})}
  function submit(type,fields,id=''){const f={dataset:{form:type,id},fields};for(const fn of handlers.submit||[])fn({target:f,preventDefault(){}})}
  function inputPrompt(id,text){for(const fn of handlers.input||[])fn({target:{dataset:{prompt:id},tagName:'TEXTAREA',style:{},scrollHeight:100,value:text,closest:()=>null}})}
  function state(){return JSON.parse(storage['cn.state.synthetic-demo'])}
  return {el,elements,handlers,storage,copied,downloads,click,view,change,submit,inputPrompt,state,confirm(v){confirmed=v},document,context};
}

test('opening a talk lazily reveals full authors, abstract and tagless input',async()=>{
  const x=boot();assert.ok(!x.el('#content').innerHTML.includes('data-form="new-note"'));await x.click('open','T001');const body=x.el('#content').innerHTML;assert.ok(body.includes('研究者B（架空）'));assert.ok(body.includes('要旨全文を開く'));assert.ok(body.includes('タグなし'));assert.ok(body.includes('data-form="new-note"'));
});
test('session dialog opens exact main session filter, and clearing it restores the day',async()=>{
  const x=boot();await x.click('session','T001');assert.ok(x.el('#dialogBody').innerHTML.includes('data-id="S-A"'));await x.click('scope','S-A');let html=x.el('#content').innerHTML;assert.ok(html.includes('T001'));assert.ok(!html.includes('data-talk="T004"'));assert.ok(x.el('#filterSummary').textContent.includes('この枠'));await x.click('clear-session');assert.ok(x.el('#content').innerHTML.includes('data-talk="T004"'));
});
test('catalogue search reports hits, clears just the keyword and resets all filters',async()=>{
  const data=structuredClone(fixture);
  data.talks[0].presentationType='poster';
  data.analysis={topicMap:{topics:[{id:'synthetic',label:'Synthetic topic',presentationIds:['T001']}]}};
  const x=boot(null,{data});
  await x.click('topic-open','synthetic');
  x.change('date',data.talks[0].date);
  x.change('ptype','poster');
  x.change('session',data.talks[0].sessionId);
  x.change('sort','id');
  await x.click('flag','T001',{kind:'attention'});
  x.change('bookmark','attention');
  x.context.setTimeout=fn=>fn();
  const search=x.el('#search');
  search.value='T001';
  for(const fn of x.handlers.input)fn({target:search});
  assert.match(x.el('#filterSummary').textContent,/検索結果 1件/);
  assert.equal(x.el('#searchClear').disabled,false);
  await x.click('clear-search');
  assert.equal(search.value,'');
  assert.equal(x.el('#searchClear').disabled,true);
  assert.equal(x.el('#bookmark').value,'attention');
  assert.equal(x.el('#ptype').value,'poster');
  assert.match(x.el('#filterSummary').textContent,/トピック：Synthetic topic/);
  await x.click('reset-filters');
  assert.match(x.el('#date').innerHTML,/<option value="all" selected>/);
  assert.equal(x.el('#bookmark').value,'all');
  assert.equal(x.el('#ptype').value,'all');
  assert.equal(x.el('#sort').value,'time');
  assert.doesNotMatch(x.el('#filterSummary').textContent,/トピック|この枠/);
  assert.match(x.el('#filterSummary').textContent,new RegExp('該当 '+data.talks.length+'件'));
  assert.equal(x.state().registers['attention:T001'].value,true);
});
test('dashboard shows idea sections and a saved talk note can be copied by itself',async()=>{
  const x=boot(),text='【アイデア】\nTry another control\n\n【結果・議論】\nAn unrelated result';
  x.submit('new-note',{text},'T001');
  x.submit('free',{title:'Synthetic free note',text:'【アイデア】\nCompare the methods'});
  await x.view('dashboard');
  const dashboard=x.el('#content').innerHTML;
  assert.match(dashboard,/アイデア（2）/);
  assert.match(dashboard,/Try another control/);
  assert.match(dashboard,/Compare the methods/);
  assert.doesNotMatch(dashboard,/An unrelated result/);
  await x.click('open','T001');
  const before=x.state(),note=Object.values(before.operations).find(n=>n.talkId==='T001');
  assert.match(x.el('#content').innerHTML,/data-action="copy-note"/);
  await x.click('copy-note',note.id);
  assert.equal(x.copied.at(-1),text);
  assert.deepEqual(x.state(),before);
});
test('tagless notes edit with a new heading tag, expand in full and require deletion confirmation',async()=>{
  const x=boot();await x.click('open','T001');x.submit('new-note',{text:'long\nfirst\nsecond\nthird\nfourth'},'T001');let ops=Object.values(x.state().operations);await x.click('edit-note',ops[0].id);x.submit('edit',{text:'#Q edited\ncontent'});assert.ok(x.el('#content').innerHTML.includes('Q&amp;A'));assert.ok(x.el('#content').innerHTML.includes('edited\ncontent'));const current=Object.values(x.state().operations).find(o=>o.text==='【Q&A】\nedited\ncontent');assert.equal(current.tag,'');x.confirm(false);await x.click('delete-note',current.id);assert.equal(Object.keys(x.state().operations).length,2);x.confirm(true);await x.click('delete-note',current.id);assert.equal(Object.keys(x.state().operations).length,3);assert.ok(!x.el('#content').innerHTML.includes('edited\ncontent'));
});
test('AI editor, defaults and talk-specific copies share the same template and rough notes',async()=>{
  const x=boot();x.submit('new-note',{text:'saved rough memo',tag:''},'T001');await x.view('ai');x.inputPrompt('prep','{{演題番号}} / {{ラフメモ}}');await x.click('prompt-default','prep');x.inputPrompt('prep','temporary');await x.click('prompt-reset','prep');await x.click('prep','T001');assert.equal(x.copied.at(-1),'T001 / saved rough memo');await x.click('post','T001');assert.ok(x.copied.at(-1).includes('saved rough memo'));await x.click('markdown');assert.match(x.downloads.at(-1),/^synthetic-demo-notes-\d{8}-\d{6}\.md$/);
});
test('schedule exposes transfers and overlaps and time edits change order',async()=>{
  const x=boot();await x.click('flag','T001',{kind:'planned'});await x.click('flag','T004',{kind:'planned'});await x.view('schedule');let html=x.el('#content').innerHTML;assert.ok(html.includes('会場移動'));assert.ok(html.includes('重複'));await x.click('edit-time','T001');x.submit('edit',{start:'09:40',end:'09:55'});html=x.el('#content').innerHTML;assert.ok(html.indexOf('data-talk="T004"')<html.indexOf('data-talk="T001"'));await x.click('flag','T001',{kind:'planned'});assert.ok(!x.el('#content').innerHTML.includes('data-talk="T001"'));
});
test('now dialog obeys independent venue and bookmark filters',async()=>{
  const x=boot();await x.click('flag','T004',{kind:'planned'});await x.click('now');assert.ok(x.el('#nowRows').innerHTML.includes('T001'));x.el('#nowBookmark').value='planned';x.el('#nowRoom').value='B';await x.click('now-refresh');assert.ok(x.el('#nowRows').innerHTML.includes('T004'));assert.ok(!x.el('#nowRows').innerHTML.includes('T001'));
});
function sharedFolder(){const files=new Map();let deny=false;return {name:'Shared folder',files,async queryPermission(){return deny?'prompt':'granted'},async requestPermission(){deny=false;return 'granted'},async *entries(){for(const name of files.keys())yield [name,{kind:'file',async getFile(){const raw=files.get(name);return {size:raw.length,lastModified:Date.UTC(2099,5,1,3,4),text:async()=>raw}}}]},async getFileHandle(name){return {async createWritable(){let content;return {async write(raw){content=raw},async close(){files.set(name,content)},async abort(){}}}}},deny(){deny=true}}}
test('mock folder transport propagates addition and removal with separate writer files',async()=>{
  const f=sharedFolder(),a=boot(f),b=boot(f);await a.view('sync');await b.view('sync');await a.click('connect');await b.click('connect');assert.equal(f.files.size,2);await a.click('flag','T002',{kind:'planned'});await a.click('cycle');await b.click('cycle');assert.equal(b.state().registers['planned:T002'].value,true);await b.click('flag','T002',{kind:'planned'});await b.click('cycle');await a.click('cycle');assert.equal(a.state().registers['planned:T002'].value,false);assert.equal(f.files.size,2);f.deny();await a.click('cycle');assert.ok(a.el('#status').textContent.includes('許可'));
});
test('folder imports are deferred while the user is typing and applied after blur',async()=>{
  const f=sharedFolder(),a=boot(f),b=boot(f);await a.click('connect');await b.click('connect');await b.click('flag','T002',{kind:'planned'});await b.click('cycle');a.document.activeElement={tagName:'TEXTAREA'};await a.click('cycle');assert.equal(a.state().registers['planned:T002'],undefined);a.document.activeElement=null;await a.click('cycle');assert.equal(a.state().registers['planned:T002'].value,true);
});

test('AI recommendation stays distinct from user stars and plans, including old-format defaults',async()=>{
  const x=boot();await x.view('talks');assert.equal(x.state().registers['attention:T001'],undefined);assert.equal(x.state().registers['planned:T001'],undefined);assert.ok(x.el('#content').innerHTML.includes('AIおすすめ'));x.change('bookmark','recommended');assert.ok(x.el('#content').innerHTML.includes('data-talk="T001"'));assert.ok(!x.el('#content').innerHTML.includes('data-talk="T005"'));await x.click('flag','T001',{kind:'attention'});assert.equal(x.state().registers['attention:T001'].value,true);
});
test('regenerated AI baseline does not overwrite a saved user removal or edited note',async()=>{
  const C=require('../web/core'),e=C.engine(C.newState('synthetic-demo'),'user',()=>1234);e.set('planned','T001',false);e.set('focus','T001','my focus');e.note({talkId:'T001',text:'my note'});const data=JSON.parse(JSON.stringify(fixture));data.talks[0].recommendation={attention:true,planned:true};const x=boot(null,{data,state:e.state});await x.click('open','T001');assert.equal(x.state().registers['planned:T001'].value,false);assert.ok(x.el('#content').innerHTML.includes('my focus'));assert.ok(x.el('#content').innerHTML.includes('my note'));
});
test('explicit schedule adoption preserves prior removals and requires confirmation',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.analysis={schedule:{items:[{kind:'talk',presentationId:'T001'},{kind:'talk',presentationId:'T004'}]}};const C=require('../web/core'),e=C.engine(C.newState('synthetic-demo'),'user');e.set('planned','T001',false);const x=boot(null,{data,state:e.state});x.confirm(false);await x.click('adopt-plan');assert.equal(x.state().registers['planned:T004'],undefined);x.confirm(true);await x.click('adopt-plan');assert.equal(x.state().registers['planned:T001'].value,false);assert.equal(x.state().registers['planned:T004'].value,true);
});
test('preparation filters keep posters separate and progress independent of attendance',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));
  data.talks[0].presentationType='oral';data.talks[1].presentationType='poster';
  data.analysis={recommendations:{preparationCards:[
    {presentationId:data.talks[0].id,summary:'Synthetic oral summary',listenFor:'Observe',deepDive:true},
    {presentationId:data.talks[1].id,summary:'Synthetic poster summary',listenFor:'Ask'}
  ]}};
  const x=boot(null,{data});await x.view('prepare');assert.ok(x.el('#content').innerHTML.includes('Synthetic oral summary'));assert.ok(!x.el('#content').innerHTML.includes('Synthetic poster summary'));
  await x.click('prep-scope','poster');assert.ok(x.el('#content').innerHTML.includes('Synthetic poster summary'));
  const target=x.el('#prepTest');target.dataset.preparation=data.talks[1].id;x.change('prepTest','overview');
  assert.equal(x.state().registers['preparation:'+data.talks[1].id].value,'overview');
  assert.equal(x.state().registers['planned:'+data.talks[1].id],undefined);
  await x.click('prep-unread');assert.ok(!x.el('#content').innerHTML.includes('Synthetic poster summary'));
  await x.click('prep-scope','deep');assert.ok(x.el('#content').innerHTML.includes('Synthetic oral summary'));
});
test('networking escapes text and starts a draft without fabricating a saved conversation',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));
  data.analysis={recommendations:{networking:{people:[{id:'synthetic-person',name:'Synthetic <Person>',affiliation:'Example institution',presentationIds:['T001'],reason:'Example',topic:'Topic',question:'Question',opener:'Hello',attendanceStatus:'unknown'}]}}};
  const x=boot(null,{data});await x.view('networking');
  assert.ok(x.el('#content').innerHTML.includes('Synthetic &lt;Person&gt;'));assert.ok(x.el('#content').innerHTML.includes('懇親会出席：未確認'));
  await x.click('contact-note','synthetic-person');assert.ok(x.el('#content').innerHTML.includes('Synthetic &lt;Person&gt;さんとの会話'));assert.equal(Object.keys(x.state().operations).length,0);
});
test('all-dates filter spans every day; free memos default to no date',async()=>{
  const x=boot();await x.view('talks');let html=x.el('#content').innerHTML;
  assert.ok(html.includes('data-talk="T001"')&&html.includes('data-talk="T006"'));assert.ok(html.includes('day-heading'));
  assert.ok(x.el('#date').innerHTML.includes('value="all" selected'));assert.ok(x.el('#session').innerHTML.includes('S-C'));
  await x.click('flag','T003',{kind:'planned'});await x.click('flag','T006',{kind:'planned'});await x.view('schedule');x.change('date','all');html=x.el('#content').innerHTML;
  assert.ok(html.includes('data-talk="T003"')&&html.includes('data-talk="T006"'));assert.ok(!html.includes('会場移動'));
  await x.view('free');assert.ok(x.el('#content').innerHTML.includes('<option value="">選択なし</option>'));assert.ok(!x.el('#content').innerHTML.includes('<option selected>'));
  x.submit('free',{title:'Synthetic',date:'2099-06-02',tag:'',text:'Synthetic memo'});
  assert.equal(Object.values(x.state().operations)[0].date,'2099-06-02');
  x.submit('free',{title:'Undated',date:'',text:'No date memo'});const undated=Object.values(x.state().operations).find(o=>o.title==='Undated');
  assert.equal(undated.date,'');assert.ok(x.el('#content').innerHTML.includes('日付なし'));
});

test('catalogue starts on all days, retains a selected day on reload and can broaden the search without clearing the keyword',async()=>{
  const search=(app,text)=>{
    app.context.setTimeout=fn=>fn();
    const field=app.el('#search');
    field.value=text;
    for(const handle of app.handlers.input)handle({target:field});
  };
  const x=boot(),html=()=>x.el('#content').innerHTML;
  assert.match(html(),/次の聴講予定[\s\S]*演題を探して予定に追加/);
  await x.click('catalog-search');
  search(x,'応用への展開');
  assert.match(html(),/data-talk="T006"/);
  x.change('date','2099-06-01');
  assert.match(html(),/2099-06-01 に条件に合う演題はありません/);
  assert.doesNotMatch(html(),/data-talk="T006"/);
  const y=boot(null,{storage:x.storage});
  search(y,'応用への展開');
  assert.match(y.el('#date').innerHTML,/<option value="2099-06-01" selected>/);
  assert.doesNotMatch(y.el('#content').innerHTML,/data-talk="T006"/);
  await y.click('search-all-dates');
  assert.equal(y.el('#search').value,'応用への展開');
  assert.match(y.el('#content').innerHTML,/data-talk="T006"/);
  await y.view('schedule');
  assert.match(y.el('#date').innerHTML,/<option value="all" selected>/);
  assert.match(y.el('#content').innerHTML,/演題を探して予定に追加/);
});

test('attendance list explains its filters when a registered talk is on another day',async()=>{
  const x=boot();
  await x.view('talks');
  const talk=()=>x.el('#content').innerHTML.match(/<article class="card" data-talk="T006">[\s\S]*?<\/article>/)?.[0]||'';
  assert.match(talk(),/<div class="talk-tools">[^<]*<button[^>]+data-kind="attention"[^>]*>★ 注目<\/button><button[^>]+data-kind="planned" aria-pressed="false">聴講予定に追加<\/button><button[^>]*>メモ・分類を開く/);
  await x.click('flag','T006',{kind:'planned'});
  assert.match(talk(),/data-kind="planned" aria-pressed="true">✓ 聴講予定に追加済み（解除）/);
  assert.match(talk(),/class="open-talk"[^>]+aria-expanded="false"/);
  await x.view('schedule');
  assert.match(x.el('#date').innerHTML,/<option value="all" selected>/);
  assert.match(x.el('#content').innerHTML,/data-talk="T006"/);
  x.change('date','2099-06-01');
  assert.match(x.el('#content').innerHTML,/現在の絞り込み（2099-06-01）/);
  assert.doesNotMatch(x.el('#content').innerHTML,/演題を探して予定に追加/);
  await x.click('reset-filters');
  assert.match(x.el('#content').innerHTML,/data-talk="T006"/);
  await x.click('flag','T006',{kind:'planned'});
  assert.equal(x.state().registers['planned:T006'].value,false);
  assert.doesNotMatch(x.el('#content').innerHTML,/data-talk="T006"/);
});

test('a chosen plan date survives navigation and reload; showing other days preserves the remaining filters and saved data',async()=>{
  const data=structuredClone(fixture);
  for(const talk of data.talks.filter(t=>['T001','T004','T006'].includes(t.id))){
    talk.presentationType=talk.id==='T004'?'poster':'oral';
    talk.keywords=['共通キーワード'];
  }
  const x=boot(null,{data});
  for(const id of ['T001','T004','T006'])await x.click('flag',id,{kind:'planned'});
  x.submit('new-note',{text:'【疑問】\n架空の質問'},'T006');
  await x.view('schedule');
  x.change('date','2099-06-01');
  await x.view('talks');
  assert.match(x.el('#date').innerHTML,/<option value="all" selected>/);
  x.change('date','2099-06-02');
  await x.view('schedule');
  assert.match(x.el('#date').innerHTML,/<option value="2099-06-01" selected>/);

  const y=boot(null,{data,storage:x.storage}),html=()=>y.el('#content').innerHTML;
  assert.match(y.el('#date').innerHTML,/<option value="2099-06-01" selected>/);
  y.change('ptype','oral');
  y.context.setTimeout=fn=>fn();
  const search=y.el('#search');
  search.value='共通キーワード';
  for(const handle of y.handlers.input)handle({target:search});
  assert.match(html(),/ほかの日にも聴講予定があります/);
  assert.match(html(),/data-talk="T001"/);
  assert.doesNotMatch(html(),/data-talk="T006"/);

  const saved=y.state();
  await y.click('schedule-all-dates');
  assert.match(y.el('#date').innerHTML,/<option value="all" selected>/);
  assert.equal(search.value,'共通キーワード');
  assert.equal(y.el('#ptype').value,'oral');
  assert.match(html(),/data-talk="T006"/);
  assert.doesNotMatch(html(),/data-talk="T004"|ほかの日にも聴講予定があります/);
  assert.deepEqual(y.state(),saved);
  await y.view('talks');
  assert.match(y.el('#date').innerHTML,/<option value="2099-06-02" selected>/);
});
test('poster ranking is an AI proposal; posters in one session do not clash and type filter narrows the plan',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));
  for(const t of data.talks){t.presentationType=t.sessionId==='S-A'?'poster':'oral';if(t.presentationType==='poster'){t.start='09:00';t.end='10:00'}}
  data.analysis={schedule:{items:[],flexibleBlocks:[{date:'2099-06-01',start:'09:00',end:'10:00',sessionId:'S-A',title:'Synthetic poster time',note:'Visit freely',priorityIds:['T002'],additionalIds:['T001']}]},recommendations:{items:[{presentationId:'T002',tier:'S',reasons:{direct:'Synthetic recommendation'}}],preparationCards:[{presentationId:'T002',summary:'Synthetic poster card',listenFor:'Ask',priorityLabel:'Look first'}]}};
  const x=boot(null,{data});await x.view('schedule');let html=x.el('#content').innerHTML;
  assert.ok(html.includes('AIの優先順位案'));assert.ok(html.indexOf('T002')<html.indexOf('T001'));assert.ok(html.includes('Look first'));
  assert.match(html,/Synthetic recommendation/);
  assert.match(html,/AI推薦 S/);
  await x.click('poster-plan-note','T002');
  assert.match(x.el('#content').innerHTML,/data-form="new-note" data-id="T002"/);
  x.submit('new-note',{text:'Synthetic note in the proposal'},'T002');
  assert.match(x.el('#content').innerHTML,/Synthetic note in the proposal/);
  await x.click('poster-plan-note','T002');
  assert.doesNotMatch(x.el('#content').innerHTML,/data-form="new-note" data-id="T002"/);
  assert.equal(x.state().registers['planned:T002'],undefined);assert.ok(!html.includes('data-talk="T002"'));
  await x.click('flag','T002',{kind:'planned'});await x.click('flag','T001',{kind:'planned'});html=x.el('#content').innerHTML;
  assert.equal(x.state().registers['planned:T002'].value,true);assert.ok(html.includes('data-talk="T002"'));assert.ok(!html.includes('重複'));
  await x.click('flag','T004',{kind:'planned'});assert.ok(x.el('#content').innerHTML.includes('重複：T004'));
  x.change('ptype','poster');html=x.el('#content').innerHTML;assert.ok(html.includes('data-talk="T001"')&&!html.includes('data-talk="T004"'));
  x.change('ptype','oral');html=x.el('#content').innerHTML;assert.ok(!html.includes('AIの優先順位案')&&html.includes('data-talk="T004"'));
});
test('poster review and the talk catalogue share note history and labels',async()=>{
  const data=structuredClone(fixture),id='T999';
  const poster=data.talks[0];
  poster.id=id;
  poster.presentationType='poster';
  for(let i=0;i<61;i++)data.talks.push({...poster,id:'S'+String(i).padStart(3,'0')});
  data.posterReview={
    scoreWeights:[35,15,25,20,5],
    rows:[{presentationId:id,scores:[24,18,15,13,8],reason:'Synthetic review reason',question:'What did you measure?'}],
    rankings:[{label:'Synthetic ranking',ids:[id]}],
    blocks:[{sessionId:poster.sessionId,priorityIds:[id],alternativeIds:[],
      visits:[{presentationId:id,start:'09:01',end:'09:06'}]}],
  };
  const x=boot(null,{data});
  assert.equal(x.el('nav [data-view="poster-review"]').hidden,false);
  await x.view('poster-review');
  assert.match(x.el('#posterReviewResults').innerHTML,/09:01–09:06/);
  assert.match(x.el('#posterReviewResults').innerHTML,/79点/);
  assert.match(x.el('#posterReviewResults').innerHTML,/Synthetic review reason/);
  assert.equal(x.state().registers['planned:'+id],undefined);
  await x.click('poster-review-open',id);
  assert.match(x.el('#posterReviewResults').innerHTML,/data-form="new-note" data-id="T999"/);
  x.submit('new-note',{text:'Synthetic poster memo'},id);
  assert.match(x.el('#posterReviewResults').innerHTML,/Synthetic poster memo/);
  await x.click('flag',id,{kind:'attention'});
  await x.click('poster-review-talk',id);
  assert.match(x.el('#content').innerHTML,/Synthetic poster memo/);
  assert.equal(x.state().registers['attention:'+id].value,true);
  await x.click('edit-note',Object.values(x.state().operations)[0].id);
  x.submit('edit',{text:'Edited from the catalogue'});
  const reopened=boot(null,{data,storage:x.storage});
  await reopened.view('poster-review');
  await reopened.click('poster-review-open',id);
  assert.match(reopened.el('#posterReviewResults').innerHTML,/Edited from the catalogue/);
  assert.doesNotMatch(reopened.el('#posterReviewResults').innerHTML,/Synthetic poster memo/);
  await reopened.click('poster-review-open',id);
  assert.doesNotMatch(reopened.el('#posterReviewResults').innerHTML,/data-form="new-note"/);
});
test('sort toggle orders by natural presentation ID across days and back to time',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));
  for(const t of data.talks){if(t.id==='T006')t.id='T9';if(t.id==='L001')t.id='T10'}
  const x=boot(null,{data});await x.view('talks');x.change('date','all');let html=x.el('#content').innerHTML;
  const pos=h=>['T001','T002','T004','T9','T10'].map(id=>h.indexOf('data-talk="'+id+'"'));
  let [t1,t2,t4,t9,t10]=pos(html);assert.ok(t1<t4&&t4<t2&&t10<t9);assert.ok(html.includes('day-heading'));
  x.change('sort','id');html=x.el('#content').innerHTML;[t1,t2,t4,t9,t10]=pos(html);
  assert.ok(t1<t2&&t2<t4&&t4<t9&&t9<t10);assert.ok(!html.includes('day-heading'));assert.equal(x.el('#sort').value,'id');
  await x.click('flag','T001',{kind:'planned'});await x.click('flag','T004',{kind:'planned'});await x.view('schedule');assert.ok(!x.el('#content').innerHTML.includes('会場移動'));
  x.change('sort','time');assert.ok(x.el('#content').innerHTML.includes('会場移動'));
});
test('one note holds tagged sections: shorthand is normalized and empty template headings are dropped',async()=>{
  const x=boot();await x.click('open','T001');
  x.submit('new-note',{tag:'',text:'Synthetic lead\n#目的 Background\n#Q Why?\n【手法】\n【疑問】 How\n#unknown stays'},'T001');
  const n=Object.values(x.state().operations)[0];
  assert.equal(n.text,'Synthetic lead\n\n【目的】\nBackground\n\n【Q&A】\nWhy?\n\n【疑問】\nHow\n#unknown stays');
  const html=x.el('#content').innerHTML;assert.ok(html.includes('note-section'));assert.ok(html.includes('<span class="badge">Q&amp;A</span>'));assert.ok(!html.includes('<span class="badge">手法</span>'));
  x.submit('new-note',{tag:'',text:'plain text only'},'T001');assert.ok(Object.values(x.state().operations).some(o=>o.text==='plain text only'));
});
test('Ctrl/Cmd+Enter saves the note form, but not while an IME is composing',async()=>{
  const x=boot();await x.click('open','T001');
  const form={dataset:{form:'new-note',id:'T001'},fields:{tag:'',text:'Synthetic quick note'}};
  const key=(extra)=>{let prevented=false;for(const fn of x.handlers.keydown||[])fn({key:'Enter',target:{closest:()=>form},preventDefault(){prevented=true},...extra});return prevented};
  assert.equal(key({ctrlKey:true,isComposing:true}),false);assert.equal(Object.keys(x.state().operations).length,0);
  assert.equal(key({metaKey:true}),true);assert.equal(Object.values(x.state().operations)[0].text,'Synthetic quick note');
  assert.equal(key({}),false);assert.equal(Object.keys(x.state().operations).length,1);
});
test('tag buttons and editable template insert headings at the cursor',async()=>{
  const x=boot();await x.click('open','T001');
  const ta={value:'abc',selectionStart:3,selectionEnd:3,style:{},scrollHeight:100,tagName:'TEXTAREA',closest:()=>null,setSelectionRange(a){this.cursor=a},focus(){}};
  const form={dataset:{form:'new-note',id:'T001'},fields:{},querySelector:()=>ta};
  const press=(action,data={})=>{const b={dataset:{action,id:'',...data},closest:()=>form};return Promise.all((x.handlers.click||[]).map(fn=>fn({target:{closest:s=>s==='[data-action]'?b:null},preventDefault(){}})))};
  await press('insert-tag',{tag:'目的'});assert.equal(ta.value,'abc\n【目的】');
  ta.value='';ta.selectionStart=ta.selectionEnd=0;await press('insert-template');assert.ok(ta.value.startsWith('【目的】\n'));assert.equal(ta.cursor,'【目的】\n'.length);
  await x.view('ai');assert.ok(!x.el('#content').innerHTML.includes('data-note-template'));await x.view('settings');assert.ok(x.el('#content').innerHTML.includes('data-note-template'));
  for(const fn of x.handlers.input||[])fn({target:{dataset:{noteTemplate:'1'},tagName:'TEXTAREA',style:{},scrollHeight:100,value:'【Synthetic】\n',closest:()=>null}});
  assert.equal(x.state().registers['prompt:noteTemplate'].value,'【Synthetic】\n');
  await x.view('talks');await x.click('open','T001');ta.value='';ta.selectionStart=ta.selectionEnd=0;await press('insert-template');assert.equal(ta.value,'【Synthetic】\n');
});
test('abstract pulldown appears on list cards and preparation cards; summary names the order',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.talks[0].abstract='Synthetic     abstract   text';data.talks[0].presentationType='oral';
  data.analysis={recommendations:{preparationCards:[{presentationId:data.talks[0].id,summary:'Synthetic card',listenFor:'Look'}]}};
  const x=boot(null,{data});await x.view('prepare');assert.ok(x.el('#content').innerHTML.includes('abstract-box'));assert.ok(x.el('#content').innerHTML.includes('Synthetic abstract text'));
  await x.view('talks');assert.ok(x.el('#content').innerHTML.includes('<summary>要旨本文</summary>'));assert.ok(x.el('#filterSummary').textContent.endsWith('時間順'));
  x.change('sort','id');assert.ok(x.el('#filterSummary').textContent.endsWith('演題番号順'));
});
test('priority sort puts S/A first, follows user tier edits, and keeps time order within a tier',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.analysis={recommendations:{items:[{presentationId:'T003',recommended:true,tier:'S'},{presentationId:'T005',recommended:true,tier:'A'}]}};
  const x=boot(null,{data});await x.view('talks');x.change('sort','priority');let h=x.el('#content').innerHTML;
  const pos=id=>h.indexOf('data-talk="'+id+'"');assert.ok(pos('T004')<pos('T003')&&pos('T003')<pos('T001')&&pos('T001')<pos('T005')&&pos('T005')<pos('T002'));
  assert.ok(x.el('#filterSummary').textContent.includes('優先度順'));assert.ok(!h.includes('day-heading'));
  const sel=x.el('#tierTest');sel.dataset.tier='T002';x.change('tierTest','S');h=x.el('#content').innerHTML;assert.ok(pos('T004')<pos('T002')&&pos('T002')<pos('T003'));
});
test('tag select is gone; custom tags can be added, edited and used as shorthand; old whole-note tags move into a heading',async()=>{
  const x=boot();await x.click('open','T001');let h=x.el('#content').innerHTML;assert.ok(!h.includes('name="tag"'));assert.ok(h.includes('＋タグ'));
  const ta={value:'',selectionStart:0,selectionEnd:0,style:{},scrollHeight:100,tagName:'TEXTAREA',closest:()=>null,setSelectionRange(){},focus(){}};
  const form={dataset:{form:'new-note',id:'T001'},fields:{},querySelector:()=>ta};
  const press=(action,data={})=>Promise.all((x.handlers.click||[]).map(fn=>fn({target:{closest:s=>s==='[data-action]'?{dataset:{action,id:'',...data},closest:()=>form}:null},preventDefault(){}})));
  x.context.window.prompt=()=>'【SynTag】';await press('add-tag');assert.equal(ta.value,'【SynTag】');
  assert.ok(x.state().registers['prompt:noteTags'].value.split('\n').includes('SynTag'));
  x.submit('new-note',{text:'#SynTag body'},'T001');assert.ok(Object.values(x.state().operations).some(o=>o.text==='【SynTag】\nbody'));
  await x.view('settings');assert.ok(x.el('#content').innerHTML.includes('data-note-tags'));
  for(const fn of x.handlers.input||[])fn({target:{dataset:{noteTags:'1'},tagName:'TEXTAREA',style:{},scrollHeight:100,value:'Only\nOnly\nSecond',closest:()=>null}});
  await x.view('talks');h=x.el('#content').innerHTML;assert.ok(h.includes('data-tag="Only"')&&h.includes('data-tag="Second"')&&!h.includes('data-tag="目的"'));
  await press('tags-reset');await x.view('talks');assert.ok(x.el('#content').innerHTML.includes('data-tag="目的"'));
  const y=boot();y.submit('free',{title:'t',date:'2099-06-01',text:'legacy'});const legacy=y.state(),op=Object.values(legacy.operations)[0];legacy.operations[op.id].tag='アイデア';
  const z=boot(null,{state:legacy});await z.view('free');await z.click('edit-note',op.id);assert.ok(z.el('#dialogBody').innerHTML.includes('【アイデア】\nlegacy'));
  z.submit('edit',{title:'t',text:'【アイデア】\nlegacy'});const tip=Object.values(z.state().operations).find(o=>o.parents.includes(op.id));assert.equal(tip.text,'【アイデア】\nlegacy');assert.equal(tip.tag,'');
});
test('exported JSON and Markdown filenames carry sortable timestamps; build time is shown when present',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.build={builtAt:'2099-05-31T12:34+09:00'};
  const x=boot(null,{data});await x.click('json');assert.match(x.downloads.at(-1),/^cn-state\.synthetic-demo\.2099-06-01T00-16-00-000Z\.export-[\w-]{6}\.json$/);
  await x.click('markdown');assert.match(x.downloads.at(-1),/^synthetic-demo-notes-\d{8}-\d{6}\.md$/);
  assert.ok(x.el('#subtitle').textContent.includes('生成 2099-05-31 12:34'));
});
test('reload returns to the same screen, filters and collapsed talk; invalid saved values fall back to defaults',async()=>{
  const x=boot();await x.view('schedule');x.change('date','all');x.change('sort','priority');await x.view('talks');x.change('bookmark','attention');await x.click('open','T004');
  const ui=JSON.parse(x.storage['cn.ui.synthetic-demo']);assert.equal(ui.view,'talks');assert.equal(ui.open,'T004');
  const y=boot(null,{storage:{'cn.ui.synthetic-demo':x.storage['cn.ui.synthetic-demo']}});
  assert.ok(y.el('#date').innerHTML.includes('value="all" selected'));assert.equal(y.el('#sort').value,'priority');assert.equal(y.el('#bookmark').value,'attention');
  assert.ok(y.el('#content').innerHTML.includes('data-talk="T004"'));
  assert.ok(!y.el('#content').innerHTML.includes('data-form="new-note" data-id="T004"'));assert.equal(Object.keys(y.state().operations).length,0);
  const z=boot(null,{storage:{'cn.ui.synthetic-demo':JSON.stringify({view:'bogus',day:'1999-01-01',order:'x',open:'NOPE',session:'S-C'})}});
  assert.ok(z.el('#date').innerHTML.includes('value="all" selected'));assert.equal(z.el('#sort').value,'time');assert.ok(!z.el('#content').innerHTML.includes('data-form="new-note"'));
});
test('unverified sources show a quiet mark with review notes instead of a per-card warning',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));
  for(const t of data.talks)t.source.status='verified';
  Object.assign(data.talks[0].source,{status:'needs_review',timeStatus:'verified',reviewNotes:['Synthetic <note>']});Object.assign(data.talks[1].source,{status:'inferred'});
  const x=boot(null,{data});await x.view('talks');const h=x.el('#content').innerHTML;
  assert.ok(!h.includes('class="warning">要確認'));assert.ok(h.includes('原本未照合 · 時刻は照合済み'));assert.ok(h.includes('title="Synthetic &lt;note&gt;"'));assert.ok(h.includes('推定値を含む'));
  assert.equal((h.match(/「原本未照合」の印は/g)||[]).length,1);
  for(const t of data.talks)t.source.status='verified';const y=boot(null,{data});await y.view('talks');assert.ok(!y.el('#content').innerHTML.includes('「原本未照合」の印は'));
});
test('dashboard is the home view: purpose, counts from user state, follow-up headings and backup reminder',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.analysis={interest:{goals:['Synthetic goal A','Synthetic goal B']},recommendations:{items:[{presentationId:'T002',recommended:true,tier:'S'}]}};
  const x=boot(null,{data});let h=x.el('#content').innerHTML;
  assert.ok(h.includes('全日程の演題を探す'));assert.ok(h.includes('data-goal="purpose"'));assert.ok(h.includes('まだJSONを書き出していません'));
  assert.ok(h.includes('<div class="meta">聴講予定</div><b>0件</b>'));
  await x.click('purpose-draft');assert.equal(x.state().registers['goal:purpose'].value,'・Synthetic goal A\n・Synthetic goal B');
  for(const fn of x.handlers.input||[])fn({target:{dataset:{goal:'purpose'},tagName:'TEXTAREA',style:{},scrollHeight:100,value:'My own purpose',closest:()=>null}});
  assert.equal(x.state().registers['goal:purpose'].value,'My own purpose');
  await x.click('flag','T006',{kind:'planned'});
  x.submit('new-note',{text:'【要フォロー】\nMail the author\n【疑問】\nWhy 5 K?'},'T001');x.submit('free',{title:'Hallway',date:'',text:'#TODO send slides'});
  await x.view('dashboard');h=x.el('#content').innerHTML;
  assert.ok(h.includes('<div class="meta">聴講予定</div><b>1件</b>'));assert.ok(h.includes('要フォロー（2）')&&h.includes('疑問・質問（1）'));
  assert.ok(h.includes('Mail the author')&&h.includes('send slides')&&h.includes('Why 5 K?'));assert.ok(h.indexOf('send slides')<h.indexOf('Mail the author'));
  assert.ok(h.includes('data-action="open" data-id="T006"'));assert.equal(x.state().registers['attention:T002'],undefined);
  await x.click('json');assert.ok(x.el('#content').innerHTML.includes('この端末の最終JSON書き出し'));
});
test('networking candidates: user can add, edit and delete; AI candidates are overridden or hidden, never rewritten',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));
  data.analysis={recommendations:{networking:{people:[{id:'synthetic-person',name:'Synthetic AI',affiliation:'Example',presentationIds:['T001'],reason:'Example',topic:'Topic',question:'Q',opener:'Hi',attendanceStatus:'unknown'}]}}};
  const x=boot(null,{data});await x.view('networking');let h=x.el('#content').innerHTML;assert.ok(h.includes('>AI候補<'));assert.ok(h.includes('＋ 交流候補を追加'));
  await x.click('add-person');assert.ok(x.el('#dialogBody').innerHTML.includes('data-form="person"'));
  x.submit('person',{name:'',affiliation:'x'});assert.equal(Object.keys(x.state().registers).filter(k=>k.startsWith('prompt:contact.')).length,0);
  x.submit('person',{name:'Synthetic <Mine>',affiliation:'Lab',topic:'Chat',presentationIds:'T002, NOPE T006',attendanceStatus:'confirmed'});
  const key=Object.keys(x.state().registers).find(k=>k.startsWith('prompt:contact.u-'));const mine=JSON.parse(x.state().registers[key].value);
  assert.deepEqual(mine.presentationIds,['T002','T006']);assert.equal(mine.attendanceStatus,'confirmed');
  h=x.el('#content').innerHTML;assert.ok(h.includes('Synthetic &lt;Mine&gt;さん'));assert.ok(h.includes('>自分で追加<'));assert.ok(h.includes('懇親会出席：確認済み'));
  const myId=key.slice('prompt:contact.'.length);
  await x.click('edit-person',myId);assert.ok(x.el('#dialogBody').innerHTML.includes('value="T002 T006"'));
  x.submit('person',{name:'Renamed',presentationIds:'T003'},myId);assert.ok(x.el('#content').innerHTML.includes('Renamedさん'));assert.equal(JSON.parse(x.state().registers[key].value).createdAt,mine.createdAt);
  await x.click('edit-person','synthetic-person');x.submit('person',{name:'Synthetic AI',topic:'My topic',presentationIds:'T001'},'synthetic-person');
  h=x.el('#content').innerHTML;assert.ok(h.includes('AI候補・編集済み')&&h.includes('My topic'));
  await x.click('contact-note',myId);assert.ok(x.el('#content').innerHTML.includes('Renamedさんとの会話'));await x.view('networking');
  x.confirm(false);await x.click('delete-person',myId);assert.ok(x.el('#content').innerHTML.includes('Renamedさん'));
  x.confirm(true);await x.click('delete-person',myId);assert.ok(!x.el('#content').innerHTML.includes('Renamedさん'));
  await x.click('delete-person','synthetic-person');h=x.el('#content').innerHTML;assert.ok(!h.includes('data-person="synthetic-person"'));assert.ok(h.includes('削除したAI候補（1）'));
  await x.click('restore-person','synthetic-person');h=x.el('#content').innerHTML;assert.ok(h.includes('data-person="synthetic-person"')&&h.includes('>AI候補<')&&!h.includes('My topic'));
  assert.equal(Object.keys(x.state().operations).length,0);x.context.CNCore.validateState(x.state(),'synthetic-demo');
});
test('copy falls back to a selectable field, then to a manual-copy dialog when clipboard access is unavailable',async()=>{
  const x=boot();x.submit('new-note',{text:'rough <memo>'},'T001');
  x.context.navigator.clipboard=undefined;let calls=0;x.document.execCommand=()=>{calls++;return true};
  await x.click('prep','T001');assert.equal(calls,1);assert.ok(!x.el('#dialog').open);
  x.document.execCommand=()=>false;await x.click('post','T001');
  assert.ok(x.el('#dialog').open);assert.ok(x.el('#dialogBody').innerHTML.includes('copy-fallback'));assert.ok(x.el('#dialogBody').innerHTML.includes('rough &lt;memo&gt;'));
  x.el('#dialog').open=false;x.context.navigator.clipboard={writeText:async()=>{throw Error('denied')}};x.document.execCommand=()=>false;await x.click('prep','T001');assert.ok(x.el('#dialog').open);
});
test('review fixes: networking view restores without AI people; conflict copies list a follow-up once',async()=>{
  const x=boot(null,{storage:{'cn.ui.synthetic-demo':JSON.stringify({view:'networking'})}});
  assert.ok(x.el('#content').innerHTML.includes('MEET · DISCUSS'));
  const y=boot();y.submit('free',{title:'t',date:'',text:'【要フォロー】\nCall back'});
  const st=y.state(),op=Object.values(st.operations)[0];
  const twin={...op,id:'conflict-copy',stamp:{...op.stamp,actor:'other-device'}};st.operations[twin.id]=twin;
  const z=boot(null,{state:st});const h=z.el('#content').innerHTML;
  assert.equal((h.match(/Call back/g)||[]).length,1);assert.ok(h.includes('要フォロー（1）'));
});
const flush=()=>new Promise(r=>setImmediate(r));
test('handoff code moves selections to another device after a preview, and shows a QR code',async()=>{
  const a=boot();await a.click('flag','T001',{kind:'attention'});await a.click('flag','T002',{kind:'planned'});
  await a.view('sync');assert.ok(a.el('#content').innerHTML.includes('id="handoffInput"'));
  await a.click('handoff-show');const dlg=a.el('#dialogBody').innerHTML;assert.ok(dlg.includes('<svg class="qr"'));assert.ok(dlg.includes('★ 注目 1件・聴講予定 1件'));
  const code=dlg.match(/CN2:[0-9A-Z$%*+\-./:]+/)[0];await a.click('handoff-copy');assert.equal(a.copied.at(-1),code);
  const b=boot();await b.click('flag','T003',{kind:'missed'});await b.view('sync');b.el('#handoffInput').value='  '+code+'\n';await b.click('handoff-check');
  const preview=b.el('#dialogBody').innerHTML;assert.ok(preview.includes('この端末で変わる選択：2件'));assert.ok(preview.includes('T001'));assert.ok(preview.includes('★ 注目：なし → あり'));assert.ok(preview.includes('data-action="handoff-apply"'));
  assert.equal(b.state().registers['planned:T002'],undefined);
  await b.click('handoff-apply');assert.equal(b.state().registers['planned:T002'].value,true);assert.equal(b.state().registers['attention:T001'].value,true);assert.equal(b.state().registers['missed:T003'].value,true);
  assert.equal(b.el('#handoffInput').value,'');assert.equal(Object.keys(b.state().operations).length,0);
});
test('handoff import keeps newer receiver changes, rejects broken codes and leaves notes alone',async()=>{
  const a=boot();await a.click('flag','T002',{kind:'planned'});a.submit('new-note',{text:'note stays on A'},'T001');await a.click('handoff-show');const code=a.el('#dialogBody').innerHTML.match(/CN2:[0-9A-Z$%*+\-./:]+/)[0];
  const b=boot();b.el('#handoffInput').value=code;await b.click('handoff-check');await b.click('handoff-apply');await b.click('flag','T002',{kind:'planned'});assert.equal(b.state().registers['planned:T002'].value,false);
  b.el('#handoffInput').value=code;await b.click('handoff-check');let html=b.el('#dialogBody').innerHTML;assert.ok(html.includes('この端末で変わる選択はありません'));assert.ok(html.includes('新しい操作 1件は変更しません'));assert.ok(!html.includes('handoff-apply'));
  assert.equal(Object.keys(b.state().operations).length,0);
  b.el('#handoffInput').value=code.slice(0,-4);await b.click('handoff-check');assert.ok(b.el('#dialogBody').innerHTML.includes('途中で切れている'));
  const other=JSON.parse(JSON.stringify(fixture));other.conference.id='another-demo';const c=boot(null,{data:other});c.el('#handoffInput').value=code;await c.click('handoff-check');assert.ok(c.el('#dialogBody').innerHTML.includes('この学会のコードではありません'));
});
test('storage that did not survive a reload, failing storage and app-handed pages show warnings',async()=>{
  const lost=boot(null,{location:{hash:'#view=talks',protocol:'file:'}});await lost.view('dashboard');assert.ok(lost.el('#content').innerHTML.includes('再読み込み前の保存が見つかりません'));assert.ok(lost.el('#toast').textContent.includes('再読み込み前の保存'));
  const kept=boot(null,{location:{hash:'#view=talks',protocol:'file:'},storage:{'cn.ui.synthetic-demo':'{"view":"talks"}'}});await kept.view('dashboard');assert.ok(!kept.el('#content').innerHTML.includes('再読み込み前の保存'));
  const handed=boot(null,{location:{hash:'',protocol:'content:'}});await handed.view('dashboard');assert.ok(handed.el('#content').innerHTML.includes('content://'));
  const broken=boot(null,{localStorage:()=>({getItem:()=>null,setItem(){throw Error('quota')}})});await broken.view('sync');assert.ok(broken.el('#content').innerHTML.includes('ブラウザ内に保存できません'));
  const plain=boot();await plain.view('dashboard');assert.ok(!plain.el('#content').innerHTML.includes('class="warning">この開き方'));
});
test('persistent storage is requested on the first change, not at load, and can be asked again',async()=>{
  let asked=0;const storage={persisted:async()=>false,persist:async()=>{asked++;return true}};
  const x=boot(null,{navigator:{storage}});await flush();assert.equal(asked,0);await x.view('sync');assert.ok(x.el('#content').innerHTML.includes('ブラウザの判断で消去されることがあります'));
  await x.click('flag','T001',{kind:'planned'});await flush();assert.equal(asked,1);await x.click('flag','T002',{kind:'planned'});await flush();assert.equal(asked,1);
  await x.view('sync');assert.ok(x.el('#content').innerHTML.includes('消去されにくい保存（ブラウザが許可済み）'));
  await x.click('persist');assert.equal(asked,2);assert.ok(x.el('#toast').textContent.includes('消去されにくい保存に設定されました'));
  const none=boot();await none.view('sync');assert.ok(none.el('#content').innerHTML.includes('このブラウザでは確認できません'));await none.click('persist');assert.ok(none.el('#toast').textContent.includes('設定できません'));
});
function posterData(){const data=JSON.parse(JSON.stringify(fixture));const s=data.sessions.find(x=>x.id==='S-B');s.format='poster';s.title='架空ポスター枠';for(const t of data.talks)if(t.sessionId==='S-B')delete t.presentationType;const t5=data.talks.find(t=>t.id==='T005');t5.id='T010';return data}
test('posters marked by a format field on the session get the type filter, no mutual clash and a board-order route',async()=>{
  const x=boot(null,{data:posterData()});assert.equal(x.el('#ptype').hidden,false);
  for(const id of ['T010','T004','T001'])await x.click('flag',id,{kind:'planned'});await x.view('schedule');let html=x.el('#content').innerHTML;
  assert.ok(html.includes('ポスター巡回リスト（掲示番号順・2件）'));const route=html.slice(html.indexOf('poster-route'));assert.ok(route.indexOf('data-route="T004"')<route.indexOf('data-route="T010"'));
  assert.ok(!html.includes('重複：T010'));assert.ok(html.includes('重複：T004'),'oral and poster still clash');
  await x.click('flag','T004',{kind:'done'});assert.ok(x.el('#content').innerHTML.includes('見た 1 / 2 件'));assert.equal(x.state().registers['done:T004'].value,true);
  x.change('ptype','oral');assert.ok(!x.el('#content').innerHTML.includes('poster-route'));
});
test('own events and a travel window: overlaps with plans, outside-window marks, edit, validation and delete',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.analysis={recommendations:{networking:{people:[{id:'p1',name:'Synthetic Person',presentationIds:['T001'],opportunity:'Poster hall'}]}}};
  const x=boot(null,{data});await x.click('flag','T001',{kind:'planned'});await x.view('schedule');assert.ok(x.el('#content').innerHTML.includes('自分の予定（0件）'));
  await x.click('add-event');assert.ok(x.el('#dialogBody').innerHTML.includes('data-form="event"'));
  x.submit('event',{title:'Lunch with lab',date:'2099-06-01',start:'09:10',end:'09:00',place:'',note:'',contactId:''});assert.ok(x.el('#toast').textContent.includes('時刻を確認'));
  x.submit('event',{title:'Lunch with lab',date:'2099-06-01',start:'09:10',end:'09:30',place:'Cafe',note:'',contactId:''});let html=x.el('#content').innerHTML;
  assert.ok(html.includes('Lunch with lab'));assert.ok(html.includes('聴講予定と重複：T001 10分'));assert.ok(html.includes('自分の予定と重複：Lunch with lab'));
  x.submit('trip',{arriveDate:'2099-06-01',arriveTime:'12:00',departDate:'',departTime:''});html=x.el('#content').innerHTML;assert.ok(html.includes('到着前・出発後の予定です'));assert.ok(html.includes('参加期間：2099-06-01 12:00'));
  const id=Object.keys(x.state().registers).find(k=>k.startsWith('prompt:event.')).slice('prompt:event.'.length);
  await x.click('edit-event',id);assert.ok(x.el('#dialogBody').innerHTML.includes('value="Lunch with lab"'));
  await x.view('networking');await x.click('person-event','p1');assert.ok(x.el('#dialogBody').innerHTML.includes('Synthetic Personさんと会う'));assert.ok(x.el('#dialogBody').innerHTML.includes('Poster hall'));
  await x.view('schedule');x.confirm(false);await x.click('delete-event',id);assert.ok(x.el('#content').innerHTML.includes('Lunch with lab'));x.confirm(true);await x.click('delete-event',id);assert.ok(!x.el('#content').innerHTML.includes('Lunch with lab'));
  assert.equal(x.state().registers['attention:T001'],undefined);
});
test('printable day sheet lists talks, poster sessions in board order with checkboxes, and own events by time',async()=>{
  const x=boot(null,{data:posterData()});let printed=0;x.context.window.print=()=>printed++;
  for(const id of ['T010','T004','T001'])await x.click('flag',id,{kind:'planned'});await x.click('flag','T004',{kind:'done'});
  await x.view('schedule');x.submit('event',{title:'Evening meetup',date:'2099-06-01',start:'18:00',end:'',place:'Lobby',note:'',contactId:''});
  await x.click('plan-sheet');const html=x.el('#content').innerHTML;
  assert.ok(html.includes('<table class="sheet">'));assert.ok(html.indexOf('T001')<html.indexOf('架空ポスター枠'));assert.ok(html.indexOf('架空ポスター枠')<html.indexOf('Evening meetup'));
  assert.ok(html.includes('☑ <b>T004</b>'));assert.ok(html.includes('☐ <b>T010</b>'));assert.ok(html.indexOf('T004</b>')<html.indexOf('T010</b>'));
  await x.click('print-plan');assert.equal(printed,1);
});
test('extra AI candidates import as display-only picks with reasons, reject other conferences and can be removed',async()=>{
  const x=boot();await x.view('ai');assert.ok(x.el('#content').innerHTML.includes('追加の候補を取り込む'));
  await x.click('picks-prompt');assert.ok(x.copied.at(-1).includes('"format":"conference-navigator-picks"'));assert.ok(x.copied.at(-1).includes('synthetic-demo'));
  x.el('#picksInput').value=JSON.stringify({format:'conference-navigator-picks',conferenceId:'other',items:[{presentationId:'T002',reason:'x'}]});await x.click('picks-import');assert.ok(x.el('#toast').textContent.includes('この学会の候補ではありません'));
  assert.ok(!Object.keys(x.state().registers).some(k=>k.startsWith('prompt:picks.')));
  x.el('#picksInput').value='```json\n'+JSON.stringify({format:'conference-navigator-picks',conferenceId:'synthetic-demo',title:'Method view',items:[{presentationId:'T002',reason:'Synthetic reason <b>',tier:'A'},{presentationId:'X999',reason:'missing'}]})+'\n```';
  await x.click('picks-import');assert.ok(x.el('#toast').textContent.includes('1件の候補を取り込みました'));assert.ok(x.el('#content').innerHTML.includes('Method view（1件'));
  await x.view('talks');x.change('bookmark','picks');let html=x.el('#content').innerHTML;assert.ok(html.includes('data-talk="T002"'));assert.ok(!html.includes('data-talk="T001"'));assert.ok(html.includes('追加候補'));
  await x.click('open','T002');assert.ok(x.el('#content').innerHTML.includes('追加候補：Method view（A）：Synthetic reason &lt;b&gt;'));
  assert.equal(x.state().registers['attention:T002'],undefined);assert.equal(x.state().registers['planned:T002'],undefined);
  await x.view('ai');const id=Object.keys(x.state().registers).find(k=>k.startsWith('prompt:picks.')).slice('prompt:picks.'.length);await x.click('picks-delete',id);
  await x.view('talks');assert.ok(!x.el('#content').innerHTML.includes('data-talk="T002"'));
});
test('related talks list shared authors and similar abstracts, and open the other talk',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));const by=id=>data.talks.find(t=>t.id===id);
  by('T001').abstract='Relaxation dispersion spectroscopy reveals protein dynamics in synthetic enzymes.';by('T004').abstract='Synthetic enzymes show protein dynamics measured by relaxation dispersion.';
  by('T006').authors=[{name:'研究者C（架空）',affiliation:'架空大学',presenting:true}];
  const x=boot(null,{data});await x.view('talks');x.change('date','all');await x.click('open','T001');let html=x.el('#content').innerHTML;
  assert.ok(html.includes('内容が近い演題'));const rel=html.slice(html.indexOf('class="related"'));assert.ok(rel.includes('T004'));assert.ok(!rel.includes('data-id="T001"'));
  await x.click('open','T002');html=x.el('#content').innerHTML;const rel2=html.slice(html.indexOf('class="related"'));assert.ok(rel2.includes('同じ著者の発表'));assert.ok(rel2.includes('T006'));assert.ok(rel2.includes('共通：研究者C（架空）'));
  await x.click('open','T003');assert.ok(!x.el('#content').innerHTML.includes('class="related"'));
});
test('topic overview counts the user state per topic and filters the note list, and stays hidden without a topic map',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.analysis={topicMap:{topics:[{id:'tp1',label:'Synthetic topic',summary:'Comparison methods',presentationIds:['T001','T004']}]}};
  const x=boot(null,{data});assert.equal(x.el('[data-view="topics"]').hidden,false);await x.click('flag','T001',{kind:'attention'});await x.view('topics');
  let html=x.el('#content').innerHTML;assert.ok(html.includes('Synthetic topic'));assert.ok(html.includes('<div class="meta">★ 注目</div><b>1</b>'));assert.ok(html.includes('<div class="meta">演題</div><b>2</b>'));
  await x.click('topic-open','tp1');html=x.el('#content').innerHTML;assert.ok(html.includes('data-talk="T001"')&&html.includes('data-talk="T004"'));assert.ok(!html.includes('data-talk="T002"'));assert.ok(x.el('#filterSummary').textContent.includes('トピック：Synthetic topic'));
  await x.click('clear-topic');assert.ok(x.el('#content').innerHTML.includes('data-talk="T002"'));
  const plain=boot();assert.equal(plain.el('[data-view="topics"]').hidden,true);
});
test('a folder that lost permission is shown as not connected, with one-click reconnect on the bar and dashboard',async()=>{
  const f=sharedFolder(),a=boot(f),b=boot(f);await a.click('connect');await b.click('connect');await a.click('flag','T002',{kind:'planned'});await a.click('cycle');await b.click('cycle');
  await b.view('sync');let html=b.el('#content').innerHTML;assert.ok(html.includes('フォルダ内の他の端末・タブのファイル（1件）'));assert.ok(/cn-state\.synthetic-demo\.[^<]+\.json/.test(html));
  await a.view('dashboard');assert.ok(a.el('#content').innerHTML.includes('フォルダ連携中：Shared folder'));assert.equal(a.el('#reconnectBtn').hidden,true);
  f.deny();await a.click('cycle');assert.equal(a.el('#reconnectBtn').hidden,false);await a.view('dashboard');html=a.el('#content').innerHTML;
  assert.ok(html.includes('前回選んだフォルダ「Shared folder」と連携していません'));assert.ok(html.includes('data-action="resume"'));
  await a.click('resume');assert.ok(a.el('#toast').textContent.includes('再接続しました'));assert.equal(a.el('#status').textContent,'フォルダ保存済み');assert.equal(a.el('#reconnectBtn').hidden,true);
  assert.ok(a.el('#content').innerHTML.includes('フォルダ連携中：Shared folder'));
  const plain=boot();await plain.view('dashboard');assert.ok(!plain.el('#content').innerHTML.includes('フォルダ連携を設定'));assert.equal(plain.el('#status').textContent,'端末内保存 / JSONで受け渡し');
  const pc=boot(sharedFolder());await pc.view('dashboard');assert.ok(pc.el('#content').innerHTML.includes('フォルダ連携を設定'));
});
test('folder connection is two clicked steps and failures name the step and the browser answer',async()=>{
  const err=name=>async()=>{const e=Error('synthetic '+name);e.name=name;throw e};
  const a=boot(null,{picker:err('AbortError')});await a.view('sync');await a.click('connect');
  assert.equal(a.el('#dialogTitle').textContent,'フォルダを接続できませんでした');let dlg=a.el('#dialogBody').innerHTML;
  assert.ok(dlg.includes('フォルダの選択が完了しませんでした'));assert.ok(dlg.includes('フォルダの選択で、ブラウザの返答：AbortError：synthetic AbortError'));assert.ok(dlg.includes('edge://settings/content/fileEditing'));assert.ok(dlg.includes('短いコード・QR'));
  let html=a.el('#content').innerHTML;assert.ok(html.includes('前回の接続：フォルダの選択が完了しませんでした'));assert.ok(html.includes('data-action="connect-help"'));
  const b=boot(null,{picker:err('NotAllowedError')});await b.view('sync');await b.click('connect');assert.ok(b.el('#dialogBody').innerHTML.includes('書き込みが止められました'));
  // Step 2: the folder is chosen read-only, then the app's own button asks for write permission.
  const handle=sharedFolder();let granted=false,allow=false,asked=[];handle.queryPermission=async()=>granted?'granted':'prompt';handle.requestPermission=async o=>{asked.push(o.mode);return allow?(granted=true,'granted'):'denied'};
  const c=boot(null,{picker:async()=>handle});await c.view('sync');await c.click('connect');
  assert.equal(c.el('#dialogTitle').textContent,'保存の許可');assert.ok(c.el('#dialogBody').innerHTML.includes('data-action="grant-write"'));assert.deepEqual(asked,[]);assert.equal(handle.files.size,0);
  await c.click('grant-write');assert.deepEqual(asked,['readwrite']);dlg=c.el('#dialogBody').innerHTML;assert.ok(dlg.includes('フォルダへの保存（書き込み）が許可されませんでした'));assert.ok(dlg.includes('保存（書き込み）の許可で、ブラウザの返答：許可されませんでした（denied）'));
  allow=true;await c.click('connect');await c.click('grant-write');assert.equal(handle.files.size,1);assert.ok(c.el('#toast').textContent.includes('と連携しました'));
  assert.ok(!c.el('#content').innerHTML.includes('前回の接続：'));assert.equal(c.el('#status').textContent,'フォルダ保存済み');
  // A folder that is already writable links right after choosing it (no extra step).
  const f=sharedFolder(),d=boot(f);await d.click('connect');assert.equal(f.files.size,1);
});

test('personal research interest overrides the embedded profile, including after clearing and reopening', async () => {
  const data = structuredClone(fixture);
  data.analysis = {interest: {profile: 'Synthetic baseline'}};
  const app = boot(null, {data});
  await app.view('settings');
  assert.match(app.el('#content').innerHTML, /Synthetic baseline/);
  const target = app.el('#researchInterest');
  target.dataset.goal = 'researchInterest';
  for (const text of ['Synthetic personal interest', '']) {
    target.value = text;
    for (const listener of app.handlers.input) listener({target});
    const reopened = boot(null, {data, state: app.state()});
    for (const action of ['prep', 'picks-prompt']) {
      await reopened.click(action, 'T001');
      const copied = reopened.copied.at(-1);
      assert.ok(copied);
      assert.ok(!copied.includes('Synthetic baseline'));
      assert.equal(copied.includes('Synthetic personal interest'), Boolean(text));
    }
  }
});

test('an official-only preview starts with searchable talks across all dates', () => {
  const data = structuredClone(fixture);
  data.analysis = {preview: true};
  const app = boot(null, {data});
  assert.equal(app.el('#filters').hidden, false);
  assert.match(app.el('#content').innerHTML, /data-talk="T006"/);
  assert.match(app.el('#content').innerHTML, /プレビュー/);
});

test('luncheon filter selects program kind independently of posters and the word lunch in other titles', async () => {
  const data = structuredClone(fixture);
  const lunch = data.talks[0], other = data.talks[1];
  lunch.kind = 'lunch';
  lunch.title = 'Fictional midday panel';
  other.kind = 'cancelled';
  other.title = 'Fictional lunch poster';
  const app = boot(null, {data});
  await app.view('talks');
  app.change('date','all');
  app.change('ptype','lunch');
  assert.equal(app.el('#lunchType').hidden,false);
  assert.ok(app.el('#content').innerHTML.includes('data-talk="'+lunch.id+'"'));
  assert.ok(!app.el('#content').innerHTML.includes('data-talk="'+other.id+'"'));
  await app.click('flag',lunch.id,{kind:'planned'});
  await app.view('schedule');
  assert.ok(app.el('#content').innerHTML.includes('data-talk="'+lunch.id+'"'));
});

test('symposium frames and bulk talk selections are independent', async () => {
  const data=structuredClone(fixture);
  const [first,parallel]=data.sessions;
  first.format=parallel.format='symposium';
  const app=boot(null,{data}),body=()=>app.el('#content').innerHTML;
  await app.click('flag','T001',{kind:'planned'});
  await app.view('symposia');
  await app.click('plan-symposium',first.id);
  assert.equal(app.state().registers['planned:T002'],undefined);
  await app.click('plan-symposium-talks',first.id);
  await app.click('sym-day-plan',first.date);
  assert.ok(body().includes('data-planned-symposium="'+first.id+'"'));
  assert.ok(body().includes(first.start+'–'+first.end));
  assert.ok(body().includes('data-talk="T001"')&&body().includes('data-talk="T002"'));
  assert.ok(!body().includes('data-talk="T003"')); // Scheduled break
  await app.click('open','T002');
  assert.match(body(),/data-id="T002" data-kind="planned" aria-pressed="true"/);
  await app.click('plan-sheet');
  assert.ok(body().includes(first.title)&&body().includes(first.start+'–'+first.end));
  await app.view('dashboard');
  assert.ok(body().includes('シンポジウム枠 · '+first.title));
  await app.view('schedule');
  assert.ok(!body().includes('と重複：'));
  await app.click('flag','T004',{kind:'planned'});
  assert.ok(body().includes('ほかの予定と重複：T004'));
  app.submit('event',{title:'Synthetic meeting',date:first.date,start:'09:50',end:'10:00'});
  assert.ok(body().includes('T004 / Synthetic meeting'));
  await app.click('plan-symposium',parallel.id);
  assert.ok(body().includes('ほかの予定と重複：'+parallel.title));
  app.change('date',data.sessions.at(-1).date);
  assert.ok(!body().includes('data-planned-symposium='));
  const restored=boot(null,{data,state:app.state()});
  await restored.click('sym-day-plan',first.date);
  assert.match(restored.el('#content').innerHTML,/data-talk="T002"/);
  await restored.click('plan-symposium',first.id);
  assert.ok(!restored.el('#content').innerHTML.includes('data-planned-symposium="'+first.id+'"'));
  assert.equal(restored.state().registers['planned:T001'].value,true);
  assert.equal(restored.state().registers['planned:T002'].value,true);
  assert.match(restored.el('#content').innerHTML,/data-talk="T002"/);
  const core=require('../web/core'),merged=core.engine(restored.state(),'another-device');
  merged.merge(app.state());
  assert.equal(merged.get('prompt','symposium.'+first.id),'0');
  assert.equal(merged.get('planned','T002'),true);
});

test('releasing a legacy symposium keeps its effective talks and preserves a later individual removal',async()=>{
  const data=structuredClone(fixture),first=data.sessions[0],C=require('../web/core');
  first.format='symposium';
  const legacy=C.engine(C.newState('synthetic-demo'),'legacy');
  legacy.set('prompt','symposium.'+first.id,'1');
  legacy.set('planned','T002',false);
  const app=boot(null,{data,state:legacy.state});
  await app.click('plan-symposium',first.id);
  assert.equal(app.state().registers['planned:T001'].value,true);
  assert.equal(app.state().registers['planned:T002'].value,false);
  assert.equal(app.state().registers['planned:T003'],undefined);
  assert.deepEqual(app.state().registers['planned:T001'].stamp,legacy.state.registers['prompt:symposium.'+first.id].stamp);
});

test('poster priorities are ranked independently within each slot',async()=>{
  const data=structuredClone(fixture);
  for(const id of ['T001','T002','T004'])data.talks.find(t=>t.id===id).presentationType='poster';
  const C=require('../web/core'),state=C.engine(C.newState('synthetic-demo'),'tester');
  for(const id of ['T001','T002'])state.set('tier',id,'B');
  const app=boot(null,{data,state:state.state});
  await app.click('poster-visit','T002',{visit:'deep'});
  await app.view('talks');
  app.change('sort','poster-slot');
  const html=app.el('#content').innerHTML;
  assert.equal(app.el('#ptype').value,'poster');
  assert.ok(html.indexOf('data-talk="T002"')<html.indexOf('data-talk="T001"'));
  assert.equal((html.match(/枠内 1位/g)||[]).length,2);
  assert.equal((html.match(/枠内 2位/g)||[]).length,1);
  for(const id of ['T001','T002','T004'])await app.click('flag',id,{kind:'planned'});
  await app.view('schedule');
  await app.click('poster-route-sort');
  const route=app.el('#content').innerHTML;
  assert.match(route,/ポスター巡回リスト（枠内の優先順・3件）/);
  assert.ok(route.indexOf('data-route="T002"')<route.indexOf('data-route="T001"'));
});

test('symposium choices use recorded AI tiers and reasons independently of personal labels', async () => {
  const data=structuredClone(fixture);
  for(const s of data.sessions)s.format='symposium';
  data.sessions[1].start=data.sessions[0].start;
  for(const t of data.talks)delete t.recommendation;
  data.analysis={recommendations:{items:[
    {presentationId:'T001',recommended:true,tier:'B',reasons:{direct:'Synthetic topic'}},
    {presentationId:'T002',recommended:false,tier:'S',reasons:{direct:'Excluded item'}},
    {presentationId:'T004',recommended:true,tier:'A',reasons:{method:'Synthetic <method>'}}
  ]}};
  const app=boot(null,{data});
  await app.click('flag','T002',{kind:'attention'});
  await app.view('symposia');
  app.change('symDate',data.sessions[0].date);
  const body=()=>app.el('#content').innerHTML;
  assert.ok(body().indexOf('data-symposium="S-B"')<body().indexOf('data-symposium="S-A"'));
  assert.ok(!body().includes('Excluded item'));
  assert.ok(body().includes('この観点の理由は未収録'));
  app.change('symAxis','method');
  assert.ok(body().includes('Synthetic &lt;method&gt;'));
  await app.click('sym-session','S-A');
  assert.ok(body().includes('data-talk="T003"')&&!body().includes('data-talk="T004"'));
  await app.view('symposia');
  app.change('symDate',data.sessions.at(-1).date);
  assert.ok(body().includes('data-symposium="S-C"')&&!body().includes('data-symposium="S-A"'));
  assert.ok(body().includes('推薦演題の登録がない会場'));
});


test('space-separated terms match across titles and authors with AND',async()=>{
  const x=boot();
  await x.view('talks');
  x.context.setTimeout=fn=>fn();
  const search=x.el('#search');
  const results=query=>{
    search.value=query;
    for(const fn of x.handlers.input)fn({target:search});
    return x.el('#content').innerHTML;
  };
  assert.match(results('Ｔ００１　研究者B'),/data-talk="T001"/);
  assert.match(results('研究者B   T001'),/data-talk="T001"/);
  assert.doesNotMatch(results('T001 nonexistent'),/data-talk="T001"/);
});
test('poster visit style switches independently and clearing wins over an old copy',async()=>{
  const data=structuredClone(fixture),id='T001',key='prompt:posterVisit.'+id;
  data.talks[0].presentationType='poster';
  const x=boot(null,{data});
  await x.click('open',id);
  await x.click('poster-visit',id,{visit:'quick'});
  assert.equal(x.state().registers[key].value,'quick');
  assert.match(x.el('#content').innerHTML,/data-visit="quick" aria-pressed="true"/);
  assert.equal(x.state().registers['planned:'+id],undefined);
  await x.click('poster-visit',id,{visit:'deep'});
  const saved=x.state();
  assert.equal(saved.registers[key].value,'deep');
  assert.equal(saved.registers['tier:'+id],undefined);
  x.change('bookmark','poster-deep');
  assert.match(x.el('#content').innerHTML,/data-talk="T001"/);
  await x.click('poster-visit',id,{visit:'deep'});
  assert.equal(x.state().registers[key].value,'');
  const C=require('../web/core'),restored=C.engine(x.state(),'other');
  restored.merge(saved);
  assert.equal(restored.state.registers[key].value,'');
  await x.click('poster-visit','T004',{visit:'quick'});
  assert.equal(x.state().registers['prompt:posterVisit.T004'],undefined);
});
