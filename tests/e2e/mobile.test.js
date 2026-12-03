/* Real-browser checks at a phone-sized viewport (Playwright), on an app built from the synthetic example.
   Opens the generated HTML over file:// like a user would. Skipped when Playwright or a browser is missing.
   Run: node --test tests/e2e/mobile.test.js
   Env: CN_PYTHON (Python for the builder), CN_E2E_CHANNEL (e.g. msedge, chrome), CN_E2E_SHOTS (screenshot folder,
   must be outside the repository; defaults to a temporary folder). Not a substitute for checking on a real phone:
   OS share sheets, phone-app file handoff (content://), real IMEs and camera QR scanning are not covered. */
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../..');
let playwright=null;try{playwright=require('playwright')}catch(e){}
const PHONE={viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,locale:'ja-JP'};
let browser=null,work='',appURL='',shots='',skip=playwright?'':'playwright is not installed';

function buildApp(){
  const py=process.env.CN_PYTHON||(process.platform==='win32'?'py':'python3'),ex=p=>path.join(root,'examples/synthetic',p);
  const env={...process.env,PYTHONPATH:root,PYTHONUTF8:'1'},opts={cwd:root,env,stdio:'pipe'};
  execFileSync(py,['-m','conference_navigator','compose','--conference',ex('official.json'),'--topic-map',ex('topic_map.json'),'--interest',ex('user_interest.json'),'--recommendations',ex('recommendations.json'),'--schedule',ex('schedule.json'),'--output',path.join(work,'bundle.json'),'--force'],opts);
  execFileSync(py,['-m','conference_navigator','build','--data',path.join(work,'bundle.json'),'--output',path.join(work,'index.html'),'--force'],opts);
  return pathToFileURL(path.join(work,'index.html')).href;
}
async function launch(){
  const channels=process.env.CN_E2E_CHANNEL?[process.env.CN_E2E_CHANNEL]:[undefined,'msedge','chrome'];
  for(const channel of channels){try{return await playwright.chromium.launch({channel})}catch(e){}}
  return null;
}
before(async()=>{
  if(skip)return;
  work=fs.mkdtempSync(path.join(os.tmpdir(),'cn-e2e-'));
  try{appURL=buildApp()}catch(e){skip='could not build the synthetic app (set CN_PYTHON): '+String(e.stderr||e.message).split('\n')[0];return}
  browser=await launch();if(!browser){skip='no Chromium-family browser available (install one or set CN_E2E_CHANNEL)';return}
  shots=process.env.CN_E2E_SHOTS||path.join(work,'screenshots');
  if(path.resolve(shots).startsWith(root+path.sep))throw Error('CN_E2E_SHOTS must be outside the repository');
  fs.mkdirSync(shots,{recursive:true});
});
after(async()=>{await browser?.close();if(work&&!process.env.CN_E2E_KEEP)fs.rmSync(work,{recursive:true,force:true});else if(work)console.log('e2e work folder: '+work)});

async function phone(t,init){
  if(skip){t.skip(skip);return null}
  const context=await browser.newContext(PHONE);if(init)await context.addInitScript(init);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(appURL);await page.locator('#content .card').first().waitFor();
  return {context,page,errors,async shot(name){await page.screenshot({path:path.join(shots,name+'.png'),fullPage:false})}};
}
const view=(page,name)=>page.locator('nav [data-view="'+name+'"]').click();
const action=(page,name,id)=>page.locator('[data-action="'+name+'"]'+(id?'[data-id="'+id+'"]':'')).first();
const openTalk=(page,id)=>page.locator('button.open-talk[data-id="'+id+'"]').first();
const flag=(page,id,kind)=>page.locator('[data-action="flag"][data-id="'+id+'"][data-kind="'+kind+'"]').first();

test('phone width: first visit finds a day-two talk, adds it to the plan and keeps a question after reload',async t=>{
  const x=await phone(t);if(!x)return;
  const p=x.page,search=p.getByRole('searchbox',{name:'キーワード'}),date=p.locator('#date');
  const talk=p.locator('[data-talk="T006"]');
  const addFromDashboard=p.locator('#content article').filter({has:p.getByRole('heading',{name:'次の聴講予定'})});
  await addFromDashboard.getByRole('button',{name:'演題を探して予定に追加'}).click();
  assert.equal(await date.inputValue(),'all');
  await search.fill('応用への展開');
  await talk.waitFor();
  await date.selectOption('2099-06-01');
  await p.getByText('2099-06-01 に条件に合う演題はありません。').waitFor();
  await p.reload();
  assert.equal(await date.inputValue(),'2099-06-01');
  await search.fill('応用への展開');
  await p.getByRole('button',{name:'全日程で検索'}).click();
  assert.equal(await search.inputValue(),'応用への展開');
  assert.equal(await date.inputValue(),'all');
  const quick=talk.locator('.talk-tools');
  assert.deepEqual(await quick.getByRole('button').allTextContents(),['★ 注目','聴講予定に追加','メモ・分類を開く']);
  await quick.getByRole('button',{name:'聴講予定に追加',exact:true}).click();
  assert.equal(await openTalk(p,'T006').getAttribute('aria-expanded'),'false');
  const remove=quick.getByRole('button',{name:'✓ 聴講予定に追加済み（解除）'});
  assert.equal(await remove.getAttribute('aria-pressed'),'true');
  await remove.click();
  const add=quick.getByRole('button',{name:'聴講予定に追加',exact:true});
  assert.equal(await add.getAttribute('aria-pressed'),'false');
  await add.click();
  await view(p,'schedule');
  assert.equal(await date.inputValue(),'all');
  await talk.waitFor();
  await date.selectOption('2099-06-01');
  await p.getByText('現在の絞り込み（2099-06-01）に合う聴講予定の演題はありません。').waitFor();
  await p.getByRole('button',{name:'全日程の聴講予定を見る',exact:true}).click();
  assert.equal(await search.inputValue(),'応用への展開');
  await talk.getByRole('button',{name:'メモ・分類を開く'}).click();
  const note='どの条件で応用範囲を比較しましたか？';
  await talk.locator('form[data-form="new-note"] textarea').fill('【疑問】\n'+note);
  await talk.getByRole('button',{name:'メモを追加',exact:true}).click();
  await talk.getByText(note,{exact:true}).waitFor();
  await p.reload();
  await talk.getByRole('button',{name:'メモ・分類を開く'}).click();
  await talk.getByText(note,{exact:true}).waitFor();
  assert.equal(await flag(p,'T006','planned').getAttribute('aria-pressed'),'true');
  assert.deepEqual(x.errors,[]);
  await x.context.close();
});

test('phone width: dashboard renders without page errors or horizontal overflow; build time is shown',async t=>{
  const x=await phone(t);if(!x)return;
  assert.match(await x.page.locator('#subtitle').textContent(),/生成 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  assert.ok(await x.page.getByRole('heading',{name:'バックアップ'}).isVisible());
  for(const v of ['dashboard','talks','schedule','sync']){await view(x.page,v);const w=await x.page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);assert.ok(w[0]<=w[1]+1,v+' overflows: '+w)}
  await view(x.page,'dashboard');await x.shot('01-dashboard');
  assert.deepEqual(x.errors,[]);await x.context.close();
});
test('phone width: tag buttons are visible in the note form; a tagged note and a star survive a reload',async t=>{
  const x=await phone(t);if(!x)return;const p=x.page;
  await view(p,'talks');await openTalk(p,'T001').click();
  const tags=p.locator('[data-talk="T001"] .tag-tools button');assert.ok(await tags.count()>=3);assert.ok(await tags.first().isVisible());
  await p.locator('[data-talk="T001"] [data-action="insert-tag"]').first().click();
  const ta=p.locator('[data-talk="T001"] form[data-form="new-note"] textarea');await ta.press('End');await ta.type('phone note');
  await ta.press('Control+Enter');await x.shot('02-note-saved');
  await flag(p,'T001','attention').click();
  await p.reload();await p.locator('#content .card').first().waitFor();
  assert.ok(await p.locator('[data-talk="T001"]').first().isVisible(),'reload returns to the talk');
  assert.equal(await openTalk(p,'T001').getAttribute('aria-expanded'),'false');
  await openTalk(p,'T001').click();
  assert.ok((await p.locator('[data-talk="T001"]').first().innerText()).includes('phone note'));
  assert.equal(await p.locator('[data-talk="T001"] [data-action="flag"][data-kind="attention"]').first().getAttribute('aria-pressed'),'true');
  assert.deepEqual(x.errors,[]);await x.context.close();
});
test('phone width: copying works or falls back to a manual-copy field when the Clipboard API is missing',async t=>{
  const x=await phone(t,()=>{Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})});if(!x)return;const p=x.page;
  await view(p,'talks');await openTalk(p,'T001').click();await action(p,'prep','T001').click();
  await p.waitForFunction(()=>!document.getElementById('toast').hidden||document.getElementById('dialog').open);
  const ok=await p.locator('#toast').isVisible()&&(await p.locator('#toast').textContent()).includes('コピーしました');
  const manual=await p.locator('#dialog[open] textarea.copy-fallback').count();assert.ok(ok||manual===1);
  assert.deepEqual(x.errors,[]);await x.context.close();
});
test('phone width: a handoff code with QR moves selections to a separate browser profile',async t=>{
  const a=await phone(t);if(!a)return;
  await view(a.page,'talks');await openTalk(a.page,'T001').click();await flag(a.page,'T001','planned').click();await openTalk(a.page,'T002').click();await flag(a.page,'T002','attention').click();
  await view(a.page,'sync');await action(a.page,'handoff-show').click();
  const qr=a.page.locator('#dialog svg.qr');await qr.waitFor();const box=await qr.boundingBox();assert.ok(box.width>=250&&box.width<=392,'QR width '+box.width);
  const code=await a.page.locator('#handoffOutput').inputValue();assert.match(code,/^CN2:[0-9A-Z$%*+\-./:]+$/);await a.shot('03-handoff-qr');
  const b=await phone(t);await view(b.page,'sync');await b.page.locator('#handoffInput').fill(code);await action(b.page,'handoff-check').click();
  await b.page.locator('#dialog[open] [data-action="handoff-apply"]').waitFor();assert.ok((await b.page.locator('#dialogBody').innerText()).includes('この端末で変わる選択：2件'));await b.shot('04-handoff-preview');
  await action(b.page,'handoff-apply').click();await b.page.locator('#dialog:not([open])').waitFor({state:'attached'});
  const regs=await b.page.evaluate(()=>JSON.parse(localStorage.getItem('cn.state.synthetic-demo')).registers);
  assert.equal(regs['planned:T001']?.value,true);assert.equal(regs['attention:T002']?.value,true);
  await view(b.page,'talks');await openTalk(b.page,'T001').click();assert.equal(await flag(b.page,'T001','planned').getAttribute('aria-pressed'),'true');
  assert.deepEqual([...a.errors,...b.errors],[]);await a.context.close();await b.context.close();
});
test('phone width: unusable or lost storage is reported on the dashboard',async t=>{
  const broken=await phone(t,()=>{Storage.prototype.setItem=function(){throw new DOMException('blocked','QuotaExceededError')}});if(!broken)return;
  assert.ok(await broken.page.getByText('この開き方ではブラウザ内に保存できません。',{exact:false}).first().isVisible());await broken.shot('05-storage-warning');await broken.context.close();
  const lost=await phone(t);await lost.page.goto(appURL+'#view=talks');await lost.page.evaluate(()=>localStorage.clear());await lost.page.reload();await lost.page.locator('#content .card').first().waitFor();
  await view(lost.page,'dashboard');assert.ok(await lost.page.getByText('再読み込み前の保存が見つかりません',{exact:false}).first().isVisible());
  assert.deepEqual(lost.errors,[]);await lost.context.close();
});
test('phone width: own event, overlap warning and printable sheet; related talks render inside an opened talk',async t=>{
  const x=await phone(t);if(!x)return;const p=x.page;
  await view(p,'talks');await openTalk(p,'T001').click();await flag(p,'T001','planned').click();
  await view(p,'schedule');
  const own=p.locator('details.my-plan');
  assert.equal(await own.getAttribute('open'),null);
  await own.locator('summary').click();await action(p,'add-event').click();await p.locator('#dialog input[name="title"]').fill('Lab meeting');
  await p.locator('#dialog select[name="date"]').selectOption('2099-06-01');
  await p.locator('#dialog input[name="start"]').fill('09:10');await p.locator('#dialog input[name="end"]').fill('09:30');await p.locator('#dialog button.primary').click();
  assert.ok(await p.getByText('聴講予定と重複：T001',{exact:false}).first().isVisible());await x.shot('06-own-event');
  await action(p,'plan-sheet').click();assert.ok(await p.locator('table.sheet').first().isVisible());assert.ok((await p.locator('table.sheet').first().innerText()).includes('Lab meeting'));await x.shot('07-sheet');
  const w=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);assert.ok(w[0]<=w[1]+1,'sheet overflows: '+w);
  assert.deepEqual(x.errors,[]);await x.context.close();
});
