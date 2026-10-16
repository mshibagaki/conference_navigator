/* Integration harness: exercises app events and generated output without claiming
   a real browser/iOS test. DOM geometry and file handles are controlled fakes. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const fixture=require('../examples/synthetic/conference.json');
const root=path.resolve(__dirname,'..');
function boot(folder=null,options={}){
  const elements=new Map(),handlers={},storage=options.state?{'cn.state.synthetic-demo':JSON.stringify(options.state)}:{},copied=[],downloads=[];let confirmed=true;
  function element(key=''){
    return {id:key.replace(/^#/,''),innerHTML:'',value:key==='#nowBookmark'?'all':'',textContent:key==='#conference-data'?JSON.stringify(options.data||fixture):'',style:{setProperty(){}},dataset:{},hidden:false,open:false,tagName:'DIV',scrollHeight:180,
      setAttribute(){},closest(){return null},getBoundingClientRect(){return {height:70}},showModal(){this.open=true},close(){this.open=false},scrollIntoView(){},focus(){},select(){},remove(){},append(){},click(){if(this.download)downloads.push(this.download)},querySelector(s){return el(s)},querySelectorAll(){return []},addEventListener(type,fn){(handlers[key+'|'+type]??=[]).push(fn)}};
  }
  function el(key){if(!elements.has(key))elements.set(key,element(key));return elements.get(key)}
  const document={activeElement:null,hidden:false,querySelector:el,getElementById:id=>el('#'+id),querySelectorAll:()=>[],documentElement:element(),body:element(),createElement:()=>element(),execCommand:()=>true,addEventListener(type,fn){(handlers[type]??=[]).push(fn)}};
  const now=Date.parse('2099-06-01T00:16:00Z');class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
  const context={document,window:{addEventListener(){},showDirectoryPicker:folder?async()=>folder:undefined,open(){}},navigator:{clipboard:{writeText:async t=>copied.push(t)}},localStorage:{getItem:k=>storage[k]||null,setItem:(k,v)=>storage[k]=v},crypto:require('node:crypto').webcrypto,Intl,Date:Clock,CSS:{escape:s=>s},Blob,URL:{createObjectURL:()=> 'blob:fake',revokeObjectURL(){}},FormData:class{constructor(f){return Object.entries(f.fields)}},confirm:()=>confirmed,alert(){},requestAnimationFrame:f=>f(),setTimeout:()=>0,clearTimeout(){},setInterval(){},console};
  vm.createContext(context);vm.runInContext(fs.readFileSync(root+'/web/core.js','utf8'),context);vm.runInContext(fs.readFileSync(root+'/web/app.js','utf8'),context);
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
test('tagless notes edit with a new tag, expand in full and require deletion confirmation',async()=>{
  const x=boot();await x.click('open','T001');x.submit('new-note',{text:'long\nfirst\nsecond\nthird\nfourth',tag:''},'T001');let ops=Object.values(x.state().operations);await x.click('edit-note',ops[0].id);x.submit('edit',{text:'edited\ncontent',tag:'Q&A'});assert.ok(x.el('#content').innerHTML.includes('Q&amp;A'));assert.ok(x.el('#content').innerHTML.includes('edited\ncontent'));const current=Object.values(x.state().operations).find(o=>o.text==='edited\ncontent');x.confirm(false);await x.click('delete-note',current.id);assert.equal(Object.keys(x.state().operations).length,2);x.confirm(true);await x.click('delete-note',current.id);assert.equal(Object.keys(x.state().operations).length,3);assert.ok(!x.el('#content').innerHTML.includes('edited\ncontent'));
});
test('AI editor, defaults and talk-specific copies share the same template and rough notes',async()=>{
  const x=boot();x.submit('new-note',{text:'saved rough memo',tag:''},'T001');await x.view('ai');x.inputPrompt('prep','{{演題番号}} / {{ラフメモ}}');await x.click('prompt-default','prep');x.inputPrompt('prep','temporary');await x.click('prompt-reset','prep');await x.click('prep','T001');assert.equal(x.copied.at(-1),'T001 / saved rough memo');await x.click('post','T001');assert.ok(x.copied.at(-1).includes('saved rough memo'));await x.click('markdown');assert.equal(x.downloads.at(-1),'synthetic-demo-notes.md');
});
test('schedule exposes transfers and overlaps and time edits change order',async()=>{
  const x=boot();await x.click('flag','T001',{kind:'planned'});await x.click('flag','T004',{kind:'planned'});await x.view('schedule');let html=x.el('#content').innerHTML;assert.ok(html.includes('会場移動'));assert.ok(html.includes('重複'));await x.click('edit-time','T001');x.submit('edit',{start:'09:40',end:'09:55'});html=x.el('#content').innerHTML;assert.ok(html.indexOf('data-talk="T004"')<html.indexOf('data-talk="T001"'));await x.click('flag','T001',{kind:'planned'});assert.ok(!x.el('#content').innerHTML.includes('data-talk="T001"'));
});
test('now dialog obeys independent venue and bookmark filters',async()=>{
  const x=boot();await x.click('flag','T004',{kind:'planned'});await x.click('now');assert.ok(x.el('#nowRows').innerHTML.includes('T001'));x.el('#nowBookmark').value='planned';x.el('#nowRoom').value='B';await x.click('now-refresh');assert.ok(x.el('#nowRows').innerHTML.includes('T004'));assert.ok(!x.el('#nowRows').innerHTML.includes('T001'));
});
function sharedFolder(){const files=new Map();let deny=false;return {name:'Shared folder',files,async queryPermission(){return deny?'prompt':'granted'},async *entries(){for(const name of files.keys())yield [name,{kind:'file',async getFile(){const raw=files.get(name);return {size:raw.length,text:async()=>raw}}}]},async getFileHandle(name){return {async createWritable(){let content;return {async write(raw){content=raw},async close(){files.set(name,content)},async abort(){}}}}},deny(){deny=true}}}
test('mock folder transport propagates addition and removal with separate writer files',async()=>{
  const f=sharedFolder(),a=boot(f),b=boot(f);await a.view('sync');await b.view('sync');await a.click('connect');await b.click('connect');assert.equal(f.files.size,2);await a.click('flag','T002',{kind:'planned'});await a.click('cycle');await b.click('cycle');assert.equal(b.state().registers['planned:T002'].value,true);await b.click('flag','T002',{kind:'planned'});await b.click('cycle');await a.click('cycle');assert.equal(a.state().registers['planned:T002'].value,false);assert.equal(f.files.size,2);f.deny();await a.click('cycle');assert.ok(a.el('#status').textContent.includes('許可'));
});
test('folder imports are deferred while the user is typing and applied after blur',async()=>{
  const f=sharedFolder(),a=boot(f),b=boot(f);await a.click('connect');await b.click('connect');await b.click('flag','T002',{kind:'planned'});await b.click('cycle');a.document.activeElement={tagName:'TEXTAREA'};await a.click('cycle');assert.equal(a.state().registers['planned:T002'],undefined);a.document.activeElement=null;await a.click('cycle');assert.equal(a.state().registers['planned:T002'].value,true);
});

test('AI recommendation stays distinct from user stars and plans, including old-format defaults',async()=>{
  const x=boot();assert.equal(x.state().registers['attention:T001'],undefined);assert.equal(x.state().registers['planned:T001'],undefined);assert.ok(x.el('#content').innerHTML.includes('AIおすすめ'));x.change('bookmark','recommended');assert.ok(x.el('#content').innerHTML.includes('data-talk="T001"'));assert.ok(!x.el('#content').innerHTML.includes('data-talk="T005"'));await x.click('flag','T001',{kind:'attention'});assert.equal(x.state().registers['attention:T001'].value,true);
});
test('regenerated AI baseline does not overwrite a saved user removal or edited note',async()=>{
  const C=require('../web/core'),e=C.engine(C.newState('synthetic-demo'),'user',()=>1234);e.set('planned','T001',false);e.set('focus','T001','my focus');e.note({talkId:'T001',text:'my note'});const data=JSON.parse(JSON.stringify(fixture));data.talks[0].recommendation={attention:true,planned:true};const x=boot(null,{data,state:e.state});await x.click('open','T001');assert.equal(x.state().registers['planned:T001'].value,false);assert.ok(x.el('#content').innerHTML.includes('my focus'));assert.ok(x.el('#content').innerHTML.includes('my note'));
});
test('explicit schedule adoption preserves prior removals and requires confirmation',async()=>{
  const data=JSON.parse(JSON.stringify(fixture));data.analysis={schedule:{items:[{kind:'talk',presentationId:'T001'},{kind:'talk',presentationId:'T004'}]}};const C=require('../web/core'),e=C.engine(C.newState('synthetic-demo'),'user');e.set('planned','T001',false);const x=boot(null,{data,state:e.state});x.confirm(false);await x.click('adopt-plan');assert.equal(x.state().registers['planned:T004'],undefined);x.confirm(true);await x.click('adopt-plan');assert.equal(x.state().registers['planned:T001'].value,false);assert.equal(x.state().registers['planned:T004'].value,true);
});
